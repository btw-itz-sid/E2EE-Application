import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { AppConfig } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DatabaseHandle {
  prisma: PrismaClient;
  mode: 'external-postgres' | 'embedded-pglite';
  close: () => Promise<void>;
}

/**
 * Splits a Prisma migration SQL script into statements and executes them idempotently
 * on an embedded PGlite instance (PostgreSQL WASM engine) when external Postgres is unavailable.
 */
async function bootstrapEmbeddedSchema(pg: PGlite): Promise<void> {
  const tableCheck = await pg.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'User'
     ) AS exists;`
  );
  if (!tableCheck.rows[0]?.exists) {
    const migrationPath = path.resolve(__dirname, '../../../../prisma/migrations/0001_init/migration.sql');
    const rawSql = await fs.readFile(migrationPath, 'utf8');
    await pg.exec(rawSql.replace(/^\uFEFF/, ''));
  }
  // This additive migration is idempotent for existing embedded demo databases.
  const blobMigrationPath = path.resolve(__dirname, '../../../../prisma/migrations/0002_encrypted_blob_storage/migration.sql');
  await pg.exec(await fs.readFile(blobMigrationPath, 'utf8'));
}

export async function createDatabase(config: AppConfig, memoryOnly = false): Promise<DatabaseHandle> {
  process.env.CIPHERCHAT_SERVER_RUNTIME = 'true';

  if (!config.USE_EMBEDDED_PG && config.NODE_ENV !== 'test') {
    const prisma = new PrismaClient({
      datasources: { db: { url: config.DATABASE_URL } },
    });
    await prisma.$connect();
    return {
      prisma,
      mode: 'external-postgres',
      close: async () => {
        await prisma.$disconnect();
      },
    };
  }

  if (!memoryOnly) {
    await fs.mkdir(config.EMBEDDED_PG_DIR, { recursive: true });
  }

  const pg = memoryOnly ? new PGlite() : new PGlite(config.EMBEDDED_PG_DIR);
  await pg.waitReady;
  await bootstrapEmbeddedSchema(pg);

  const socketServer = new PGLiteSocketServer({
    db: pg,
    host: '127.0.0.1',
    port: 0,
  });
  await socketServer.start();
  const serverPort = (socketServer as unknown as { server?: { address?: () => { port: number } } })
    .server?.address?.()?.port;

  // Single connection limit prevents pool contention on embedded single-worker PGlite
  const listenUrl = `postgresql://postgres:postgres@127.0.0.1:${serverPort ?? 54329}/postgres?sslmode=disable&connection_limit=1`;

  const prisma = new PrismaClient({
    datasources: { db: { url: listenUrl } },
  });
  await prisma.$connect();

  return {
    prisma,
    mode: 'embedded-pglite',
    close: async () => {
      await prisma.$disconnect();
      await socketServer.stop();
      await pg.close();
    },
  };
}
