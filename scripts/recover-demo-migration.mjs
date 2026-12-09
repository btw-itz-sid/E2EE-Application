// One-time recovery for the initial demo migration's leading UTF-8 BOM.
// Refuse recovery if the failure differs or an application User table exists.
import { PrismaClient } from '@prisma/client';
import { spawnSync } from 'node:child_process';

const prisma = new PrismaClient();
try {
  const failures = await prisma.$queryRaw`
    SELECT migration_name, logs FROM "_prisma_migrations"
    WHERE finished_at IS NULL AND rolled_back_at IS NULL
  `;
  const [schema] = await prisma.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'User'
    ) AS "hasUsers"
  `;
  if (failures.length) {
    const failure = failures[0];
    const log = failure.logs || '';
    if (failures.length !== 1 || failure.migration_name !== '0001_init' || schema.hasUsers ||
        !log.includes('syntax error at or near') || !(/\uFEFF|feff/i.test(log))) {
      throw new Error('Recovery refused: this is not the known empty-database BOM failure.');
    }
    const recovery = spawnSync(process.execPath, [
      'node_modules/prisma/build/index.js', 'migrate', 'resolve', '--rolled-back', '0001_init',
      '--schema=prisma/schema.prisma',
    ], { stdio: 'inherit' });
    if (recovery.error || recovery.status !== 0) throw new Error('Migration recovery failed.');
  }
} finally {
  await prisma.$disconnect();
}
await import('./start-cloud.mjs');
