import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/env.js';
import type { CacheStore } from '../services/redis.js';
import { verifyAccessToken, type AccessTokenPayload } from '../services/security.js';

export interface AuthenticatedRequest extends Request {
  auth?: AccessTokenPayload;
}

export function getParam(req: Request, name: string): string {
  const val = req.params[name];
  if (Array.isArray(val)) return val[0] ?? '';
  return val ?? '';
}

export function extractAccessToken(req: Request): string | null {
  const cookieToken = req.cookies?.cc_access;
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

export function createAuthMiddleware(config: AppConfig, prisma: PrismaClient, cache: CacheStore) {
  return async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractAccessToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    let payload: AccessTokenPayload;
    try {
      payload = verifyAccessToken(token, config);
    } catch {
      res.status(401).json({ error: 'Invalid or expired access token' });
      return;
    }

    try {
      const revokedFlag = await cache.get(`revoked:session:${payload.sessionId}`);
      if (revokedFlag) {
        res.status(401).json({ error: 'Session has been revoked' });
        return;
      }

      const session = await prisma.userSession.findUnique({
        where: { id: payload.sessionId },
        include: { user: { select: { id: true, isSuspended: true, role: true } } },
      });

      if (!session || session.revokedAt || session.expiresAt < new Date()) {
        res.status(401).json({ error: 'Session expired or revoked' });
        return;
      }

      if (session.user.isSuspended) {
        res.status(403).json({ error: 'Account is suspended' });
        return;
      }

      req.auth = { ...payload, role: session.user.role };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.auth.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  next();
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function createRateLimiter(
  cache: CacheStore,
  options: { prefix: string; maxRequests: number; windowSeconds: number }
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `rl:${options.prefix}:${ip}`;
    const count = await cache.incrWithWindow(key, options.windowSeconds);
    if (count > options.maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
      });
      return;
    }
    next();
  };
}
