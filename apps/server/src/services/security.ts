import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import * as OTPAuth from 'otpauth';
import type { AppConfig } from '../config/env.js';

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: 'USER' | 'ADMIN';
  sessionId: string;
  deviceId: string;
}

export function signAccessToken(payload: AccessTokenPayload, config: AppConfig): string {
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, { expiresIn: '15m' });
}

export function verifyAccessToken(token: string, config: AppConfig): AccessTokenPayload {
  return jwt.verify(token, config.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

export function signRefreshToken(
  payload: { sub: string; sessionId: string; jti: string },
  config: AppConfig
): string {
  return jwt.sign(payload, config.JWT_REFRESH_SECRET, { expiresIn: '7d' });
}

export function verifyRefreshToken(
  token: string,
  config: AppConfig
): { sub: string; sessionId: string; jti: string } {
  return jwt.verify(token, config.JWT_REFRESH_SECRET) as {
    sub: string;
    sessionId: string;
    jti: string;
  };
}

export function encryptServerSecret(plaintext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decryptServerSecret(encoded: string, hexKey: string): string {
  const [ivB64, tagB64, ctB64] = encoded.split(':');
  if (!ivB64 || !tagB64 || !ctB64) throw new Error('Invalid encrypted secret');
  const key = Buffer.from(hexKey, 'hex');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function generateTotpSetup(username: string): {
  base32Secret: string;
  otpauthUrl: string;
} {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'CipherChat',
    label: username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  return {
    base32Secret: secret.base32,
    otpauthUrl: totp.toString(),
  };
}

export function verifyTotpCode(base32Secret: string, code: string): boolean {
  const totp = new OTPAuth.TOTP({
    issuer: 'CipherChat',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  const delta = totp.validate({ token: code, window: 1 });
  return delta !== null;
}

export function computeKeyFingerprintServer(ecdhJwk: Record<string, unknown>, ecdsaJwk: Record<string, unknown>): string {
  const canonical = JSON.stringify({
    ecdh: { kty: ecdhJwk.kty, crv: ecdhJwk.crv, x: ecdhJwk.x, y: ecdhJwk.y },
    ecdsa: { kty: ecdsaJwk.kty, crv: ecdsaJwk.crv, x: ecdsaJwk.x, y: ecdsaJwk.y },
  });
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}
