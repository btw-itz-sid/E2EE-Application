import type { Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/env.js';
import type { CacheStore } from '../services/redis.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  computeKeyFingerprintServer,
  decryptServerSecret,
  encryptServerSecret,
  generateRandomToken,
  generateTotpSetup,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
  verifyTotpCode,
} from '../services/security.js';
import type {
  ForgotPasswordSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
} from '@cipherchat/shared';
import type { z } from 'zod';

function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  config: AppConfig
): void {
  const secure = config.NODE_ENV === 'production';
  res.cookie('cc_access', accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('cc_refresh', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

function clearAuthCookies(res: Response): void {
  res.clearCookie('cc_access', { path: '/' });
  res.clearCookie('cc_refresh', { path: '/api/auth' });
}

export function createAuthController(prisma: PrismaClient, config: AppConfig, cache: CacheStore) {
  return {
    async register(req: Request, res: Response): Promise<void> {
      const input = req.body as z.infer<typeof RegisterSchema>;
      const email = input.email.toLowerCase();
      const username = input.username.toLowerCase();

      const existing = await prisma.user.findFirst({
        where: { OR: [{ email }, { username }] },
      });
      if (existing) {
        res.status(409).json({
          error:
            existing.email === email
              ? 'An account with this email already exists'
              : 'Username is already taken',
        });
        return;
      }

      const passwordHash = await hashPassword(input.password);
      const verifyToken = generateRandomToken(24);
      const fingerprint = computeKeyFingerprintServer(input.ecdhPublicJwk, input.ecdsaPublicJwk);

      const result = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            username,
            displayName: input.displayName,
            passwordHash,
            emailVerifyTokenHash: sha256Hex(verifyToken),
            emailVerifyExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });

        const device = await tx.device.create({
          data: {
            userId: user.id,
            deviceName: input.deviceName,
            fingerprint: input.deviceFingerprint,
            userAgent: req.headers['user-agent']?.slice(0, 200) || null,
          },
        });

        const publicKey = await tx.publicKey.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            ecdhPublicJwk: input.ecdhPublicJwk,
            ecdsaPublicJwk: input.ecdsaPublicJwk,
            fingerprint,
            keyVersion: 1,
            isActive: true,
          },
        });

        const jti = generateRandomToken(16);
        const placeholderHash = sha256Hex(jti);
        const session = await tx.userSession.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            refreshTokenHash: placeholderHash,
            ipAddress: req.ip || null,
            userAgent: req.headers['user-agent']?.slice(0, 200) || null,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
        });

        const refreshToken = signRefreshToken({ sub: user.id, sessionId: session.id, jti }, config);
        await tx.userSession.update({
          where: { id: session.id },
          data: { refreshTokenHash: sha256Hex(refreshToken) },
        });

        await tx.securityEvent.create({
          data: {
            userId: user.id,
            eventType: 'USER_REGISTERED',
            severity: 'INFO',
            ipAddress: req.ip || null,
            details: { deviceId: device.id, keyFingerprint: fingerprint },
          },
        });

        return { user, device, publicKey, session, refreshToken };
      });

      const accessToken = signAccessToken(
        {
          sub: result.user.id,
          username: result.user.username,
          role: result.user.role,
          sessionId: result.session.id,
          deviceId: result.device.id,
        },
        config
      );

      setAuthCookies(res, accessToken, result.refreshToken, config);

      res.status(201).json({
        accessToken,
        user: {
          id: result.user.id,
          email: result.user.email,
          username: result.user.username,
          displayName: result.user.displayName,
          role: result.user.role,
          bio: result.user.bio,
          statusText: result.user.statusText,
          emailVerified: result.user.emailVerified,
          twoFactorEnabled: result.user.twoFactorEnabled,
        },
        device: result.device,
        publicKey: result.publicKey,
        // Returned in non-production for capstone verification demos without SMTP server
        ...(config.NODE_ENV !== 'production' ? { devEmailVerifyToken: verifyToken } : {}),
      });
    },

    async login(req: Request, res: Response): Promise<void> {
      const input = req.body as z.infer<typeof LoginSchema>;
      const identifier = input.identifier.toLowerCase();

      const user = await prisma.user.findFirst({
        where: { OR: [{ email: identifier }, { username: identifier }] },
      });

      if (!user) {
        await prisma.securityEvent.create({
          data: {
            eventType: 'LOGIN_FAILED_UNKNOWN',
            severity: 'WARN',
            ipAddress: req.ip || null,
          },
        });
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }

      if (user.isSuspended) {
        res.status(403).json({ error: 'Account has been suspended by an administrator' });
        return;
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        res.status(429).json({
          error: 'Account temporarily locked due to repeated failed login attempts',
        });
        return;
      }

      const validPassword = await verifyPassword(user.passwordHash, input.password);
      if (!validPassword) {
        const nextAttempts = user.failedLoginAttempts + 1;
        const lockUntil = nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: nextAttempts,
            lockedUntil: lockUntil,
          },
        });
        await prisma.securityEvent.create({
          data: {
            userId: user.id,
            eventType: 'LOGIN_FAILED_PASSWORD',
            severity: lockUntil ? 'HIGH' : 'WARN',
            ipAddress: req.ip || null,
            details: { failedLoginAttempts: nextAttempts },
          },
        });
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }

      if (user.twoFactorEnabled && user.twoFactorSecretEnc) {
        if (!input.totpCode) {
          res.status(202).json({ requiresTwoFactor: true });
          return;
        }
        const secret = decryptServerSecret(user.twoFactorSecretEnc, config.TOTP_ENCRYPTION_KEY);
        if (!verifyTotpCode(secret, input.totpCode)) {
          await prisma.securityEvent.create({
            data: {
              userId: user.id,
              eventType: 'LOGIN_FAILED_2FA',
              severity: 'WARN',
              ipAddress: req.ip || null,
            },
          });
          res.status(401).json({ error: 'Invalid two-factor authentication code' });
          return;
        }
      }

      const loginData = await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null, lastSeenAt: new Date() },
        });

        const device = await tx.device.upsert({
          where: {
            userId_fingerprint: {
              userId: user.id,
              fingerprint: input.deviceFingerprint,
            },
          },
          update: {
            deviceName: input.deviceName,
            isActive: true,
            lastActiveAt: new Date(),
            userAgent: req.headers['user-agent']?.slice(0, 200) || null,
          },
          create: {
            userId: user.id,
            deviceName: input.deviceName,
            fingerprint: input.deviceFingerprint,
            userAgent: req.headers['user-agent']?.slice(0, 200) || null,
          },
        });

        let activeKey = await tx.publicKey.findFirst({
          where: { userId: user.id, deviceId: device.id, isActive: true },
          orderBy: { createdAt: 'desc' },
        });

        if (input.ecdhPublicJwk && input.ecdsaPublicJwk) {
          const newFp = computeKeyFingerprintServer(input.ecdhPublicJwk, input.ecdsaPublicJwk);
          if (!activeKey || activeKey.fingerprint !== newFp) {
            if (activeKey) {
              await tx.publicKey.updateMany({
                where: { userId: user.id, deviceId: device.id, isActive: true },
                data: { isActive: false, revokedAt: new Date() },
              });
            }
            const nextVersion = (activeKey?.keyVersion ?? 0) + 1;
            activeKey = await tx.publicKey.create({
              data: {
                userId: user.id,
                deviceId: device.id,
                ecdhPublicJwk: input.ecdhPublicJwk,
                ecdsaPublicJwk: input.ecdsaPublicJwk,
                fingerprint: newFp,
                keyVersion: nextVersion,
                isActive: true,
              },
            });

            await tx.securityEvent.create({
              data: {
                userId: user.id,
                eventType: 'PUBLIC_KEY_REGISTERED',
                severity: nextVersion > 1 ? 'WARN' : 'INFO',
                ipAddress: req.ip || null,
                details: { deviceId: device.id, fingerprint: newFp, keyVersion: nextVersion },
              },
            });
          }
        }

        const jti = generateRandomToken(16);
        const session = await tx.userSession.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            refreshTokenHash: sha256Hex(jti),
            ipAddress: req.ip || null,
            userAgent: req.headers['user-agent']?.slice(0, 200) || null,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
        });

        const refreshToken = signRefreshToken({ sub: user.id, sessionId: session.id, jti }, config);
        await tx.userSession.update({
          where: { id: session.id },
          data: { refreshTokenHash: sha256Hex(refreshToken) },
        });

        await tx.securityEvent.create({
          data: {
            userId: user.id,
            eventType: 'LOGIN_SUCCESS',
            severity: 'INFO',
            ipAddress: req.ip || null,
            details: { deviceId: device.id, sessionId: session.id },
          },
        });

        return { device, activeKey, session, refreshToken };
      });

      const accessToken = signAccessToken(
        {
          sub: user.id,
          username: user.username,
          role: user.role,
          sessionId: loginData.session.id,
          deviceId: loginData.device.id,
        },
        config
      );

      setAuthCookies(res, accessToken, loginData.refreshToken, config);

      res.json({
        accessToken,
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
          bio: user.bio,
          statusText: user.statusText,
          avatarUrl: user.avatarUrl,
          emailVerified: user.emailVerified,
          twoFactorEnabled: user.twoFactorEnabled,
          lastSeenVisibility: user.lastSeenVisibility,
          readReceiptsEnabled: user.readReceiptsEnabled,
          typingIndicatorsEnabled: user.typingIndicatorsEnabled,
        },
        device: loginData.device,
        publicKey: loginData.activeKey,
      });
    },

    async refresh(req: Request, res: Response): Promise<void> {
      const token = req.cookies?.cc_refresh;
      if (typeof token !== 'string' || !token) {
        res.status(401).json({ error: 'Missing refresh token' });
        return;
      }

      try {
        const decoded = verifyRefreshToken(token, config);
        const tokenHash = sha256Hex(token);
        const session = await prisma.userSession.findUnique({
          where: { id: decoded.sessionId },
          include: { user: true },
        });

        if (
          !session ||
          session.revokedAt ||
          session.expiresAt < new Date() ||
          session.refreshTokenHash !== tokenHash
        ) {
          // Reuse detection: if token hash mismatches an active session, revoke the session
          if (session && !session.revokedAt) {
            await prisma.userSession.update({
              where: { id: session.id },
              data: { revokedAt: new Date() },
            });
            await cache.set(`revoked:session:${session.id}`, '1', 900);
          }
          clearAuthCookies(res);
          res.status(401).json({ error: 'Refresh token invalid or reused' });
          return;
        }

        const nextJti = generateRandomToken(16);
        const nextRefresh = signRefreshToken(
          { sub: session.userId, sessionId: session.id, jti: nextJti },
          config
        );

        await prisma.userSession.update({
          where: { id: session.id },
          data: {
            refreshTokenHash: sha256Hex(nextRefresh),
            lastUsedAt: new Date(),
          },
        });

        const nextAccess = signAccessToken(
          {
            sub: session.user.id,
            username: session.user.username,
            role: session.user.role,
            sessionId: session.id,
            deviceId: session.deviceId || 'web',
          },
          config
        );

        setAuthCookies(res, nextAccess, nextRefresh, config);
        res.json({ accessToken: nextAccess });
      } catch {
        clearAuthCookies(res);
        res.status(401).json({ error: 'Invalid refresh token' });
      }
    },

    async logout(req: AuthenticatedRequest, res: Response): Promise<void> {
      if (req.auth?.sessionId) {
        await prisma.userSession.updateMany({
          where: { id: req.auth.sessionId },
          data: { revokedAt: new Date() },
        });
        await cache.set(`revoked:session:${req.auth.sessionId}`, '1', 900);
      }
      clearAuthCookies(res);
      res.json({ ok: true });
    },

    async verifyEmail(req: Request, res: Response): Promise<void> {
      const { token } = req.body as { token: string };
      const hash = sha256Hex(token);
      const user = await prisma.user.findFirst({
        where: {
          emailVerifyTokenHash: hash,
          emailVerifyExpiresAt: { gt: new Date() },
        },
      });
      if (!user) {
        res.status(400).json({ error: 'Invalid or expired verification token' });
        return;
      }
      await prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          emailVerifyTokenHash: null,
          emailVerifyExpiresAt: null,
        },
      });
      res.json({ verified: true });
    },

    async forgotPassword(req: Request, res: Response): Promise<void> {
      const { email } = req.body as z.infer<typeof ForgotPasswordSchema>;
      const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
      if (!user) {
        // Never leak account existence
        res.json({ ok: true, message: 'If an account exists, reset instructions were prepared.' });
        return;
      }
      const rawToken = generateRandomToken(24);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetPasswordTokenHash: sha256Hex(rawToken),
          resetPasswordExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      await prisma.securityEvent.create({
        data: {
          userId: user.id,
          eventType: 'PASSWORD_RESET_REQUESTED',
          severity: 'INFO',
          ipAddress: req.ip || null,
        },
      });
      res.json({
        ok: true,
        message: 'If an account exists, reset instructions were prepared.',
        ...(config.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
      });
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      const { token, newPassword } = req.body as z.infer<typeof ResetPasswordSchema>;
      const user = await prisma.user.findFirst({
        where: {
          resetPasswordTokenHash: sha256Hex(token),
          resetPasswordExpiresAt: { gt: new Date() },
        },
      });
      if (!user) {
        res.status(400).json({ error: 'Invalid or expired reset token' });
        return;
      }
      const passwordHash = await hashPassword(newPassword);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash,
            resetPasswordTokenHash: null,
            resetPasswordExpiresAt: null,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
        // Revoke all existing sessions after password reset
        await tx.userSession.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.securityEvent.create({
          data: {
            userId: user.id,
            eventType: 'PASSWORD_RESET_COMPLETED',
            severity: 'WARN',
            ipAddress: req.ip || null,
          },
        });
      });
      res.json({ ok: true });
    },

    async me(req: AuthenticatedRequest, res: Response): Promise<void> {
      const user = await prisma.user.findUnique({
        where: { id: req.auth!.sub },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          role: true,
          avatarUrl: true,
          bio: true,
          statusText: true,
          emailVerified: true,
          twoFactorEnabled: true,
          lastSeenVisibility: true,
          readReceiptsEnabled: true,
          typingIndicatorsEnabled: true,
          lastSeenAt: true,
          createdAt: true,
        },
      });
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const publicKey = await prisma.publicKey.findFirst({
        where: { userId: user.id, deviceId: req.auth!.deviceId, isActive: true },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ user, publicKey, deviceId: req.auth!.deviceId, sessionId: req.auth!.sessionId });
    },

    async setupTwoFactor(req: AuthenticatedRequest, res: Response): Promise<void> {
      const setup = generateTotpSetup(req.auth!.username);
      const enc = encryptServerSecret(setup.base32Secret, config.TOTP_ENCRYPTION_KEY);
      await prisma.user.update({
        where: { id: req.auth!.sub },
        data: { twoFactorSecretEnc: enc },
      });
      res.json({ otpauthUrl: setup.otpauthUrl, manualSecret: setup.base32Secret });
    },

    async enableTwoFactor(req: AuthenticatedRequest, res: Response): Promise<void> {
      const { code } = req.body as { code: string };
      const user = await prisma.user.findUnique({ where: { id: req.auth!.sub } });
      if (!user?.twoFactorSecretEnc) {
        res.status(400).json({ error: 'Run 2FA setup first' });
        return;
      }
      const secret = decryptServerSecret(user.twoFactorSecretEnc, config.TOTP_ENCRYPTION_KEY);
      if (!verifyTotpCode(secret, code)) {
        res.status(400).json({ error: 'Invalid 2FA verification code' });
        return;
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true },
      });
      await prisma.securityEvent.create({
        data: {
          userId: user.id,
          eventType: 'TWO_FACTOR_ENABLED',
          severity: 'INFO',
        },
      });
      res.json({ twoFactorEnabled: true });
    },

    async disableTwoFactor(req: AuthenticatedRequest, res: Response): Promise<void> {
      await prisma.user.update({
        where: { id: req.auth!.sub },
        data: { twoFactorEnabled: false, twoFactorSecretEnc: null },
      });
      await prisma.securityEvent.create({
        data: {
          userId: req.auth!.sub,
          eventType: 'TWO_FACTOR_DISABLED',
          severity: 'WARN',
        },
      });
      res.json({ twoFactorEnabled: false });
    },
  };
}
