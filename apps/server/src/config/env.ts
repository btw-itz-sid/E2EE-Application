import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string()
    .default('postgresql://postgres:postgres@localhost:5432/cipherchat?schema=public'),
  USE_EMBEDDED_PG: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? process.env.NODE_ENV !== 'production' : v === 'true')),
  EMBEDDED_PG_DIR: z.string().default(path.resolve(__dirname, '../../data/pglite')),
  REDIS_URL: z.string().optional().default(''),
  CLIENT_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default(crypto.createHash('sha256').update('cipherchat-dev-access-secret').digest('hex')),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default(crypto.createHash('sha256').update('cipherchat-dev-refresh-secret').digest('hex')),
  TOTP_ENCRYPTION_KEY: z
    .string()
    .length(64)
    .default(crypto.createHash('sha256').update('cipherchat-dev-totp-key').digest('hex')),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('cipherchat-blobs'),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  BLOB_STORAGE_DIR: z.string().default(path.resolve(__dirname, '../../data/encrypted-blobs')),
  BLOB_STORAGE_DRIVER: z.enum(['local', 'postgres']).default('local'),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  const merged = { ...process.env, ...overrides };
  return EnvSchema.parse(merged);
}
