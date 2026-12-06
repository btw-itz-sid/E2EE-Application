import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Ephemeral fallback secrets for local development if .env is not provided
const devFallbackSecret = process.env.JWT_SECRET || crypto.createHash('sha256').update('e2ee-chat-dev-jwt-secret').digest('hex');
const devFallbackPepper = process.env.SALT_PEPPER || crypto.createHash('sha256').update('e2ee-chat-dev-pepper').digest('hex');

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: devFallbackSecret,
  saltPepper: devFallbackPepper,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  dbPath: process.env.DB_PATH
    ? path.resolve(__dirname, '..', process.env.DB_PATH)
    : path.resolve(__dirname, '../data/e2ee-chat.db'),
};
