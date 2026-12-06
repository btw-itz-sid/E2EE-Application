import type { Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { getParam, type AuthenticatedRequest } from '../middleware/auth.js';
import type { CacheStore } from '../services/redis.js';
import type { BlobStorageService } from '../services/storage.js';
import type {
  AdminReportUpdateSchema,
  AdminUserActionSchema,
  CreateAbuseReportSchema,
} from '@cipherchat/shared';
import type { z } from 'zod';

export function createAdminController(
  prisma: PrismaClient,
  cache: CacheStore,
  storage: BlobStorageService,
  dbMode: string
) {
  return {
    async submitAbuseReport(req: AuthenticatedRequest, res: Response): Promise<void> {
      const input = req.body as z.infer<typeof CreateAbuseReportSchema>;
      const report = await prisma.abuseReport.create({
        data: {
          reporterId: req.auth!.sub,
          reportedUserId: input.reportedUserId,
          conversationId: input.conversationId || null,
          messageId: input.messageId || null,
          reason: input.reason,
          // Plaintext is stored ONLY if the reporting user explicitly chooses to disclose it
          disclosedPlaintext: input.disclosedPlaintext || null,
        },
      });
      res.status(201).json({ report });
    },

    async overview(_req: AuthenticatedRequest, res: Response): Promise<void> {
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [
        totalUsers,
        activeUsers24h,
        totalConversations,
        groupCount,
        encryptedMessages,
        encryptedAttachments,
        failedAuthCount,
        openReports,
        storageBytes,
        redisOk,
      ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { lastSeenAt: { gte: yesterday } } }),
        prisma.conversation.count(),
        prisma.conversation.count({ where: { type: 'GROUP' } }),
        prisma.encryptedMessage.count(),
        prisma.encryptedAttachment.count(),
        prisma.securityEvent.count({
          where: { eventType: { startsWith: 'LOGIN_FAILED' }, createdAt: { gte: yesterday } },
        }),
        prisma.abuseReport.count({ where: { status: 'OPEN' } }),
        storage.getTotalBytes(),
        cache.ping(),
      ]);

      const onlineUsers = await cache.smembers('presence:online_users');

      res.json({
        metrics: {
          totalUsers,
          activeUsers24h,
          onlineNow: onlineUsers.length,
          totalConversations,
          groupCount,
          directCount: totalConversations - groupCount,
          encryptedMessages,
          encryptedAttachments,
          failedAuth24h: failedAuthCount,
          openReports,
          storageBytes,
        },
        health: {
          database: dbMode,
          redisMode: cache.mode,
          redisConnected: redisOk,
          storageMode: storage.mode,
          zeroKnowledgeAdminGuarantee:
            'Administrators cannot access decrypted private conversations, private keys, or shared secrets.',
        },
      });
    },

    async listUsers(_req: AuthenticatedRequest, res: Response): Promise<void> {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          role: true,
          emailVerified: true,
          twoFactorEnabled: true,
          isSuspended: true,
          failedLoginAttempts: true,
          lastSeenAt: true,
          createdAt: true,
          _count: { select: { sentMessages: true, devices: true } },
        },
      });
      res.json({ users });
    },

    async updateUser(req: AuthenticatedRequest, res: Response): Promise<void> {
      const targetId = getParam(req, 'id');
      const input = req.body as z.infer<typeof AdminUserActionSchema>;
      const updated = await prisma.user.update({
        where: { id: targetId },
        data: {
          ...(typeof input.isSuspended === 'boolean' ? { isSuspended: input.isSuspended } : {}),
          ...(input.role ? { role: input.role } : {}),
        },
        select: { id: true, username: true, role: true, isSuspended: true },
      });

      await prisma.auditLog.create({
        data: {
          actorId: req.auth!.sub,
          action: 'ADMIN_USER_UPDATED',
          targetType: 'User',
          targetId,
          metadata: input,
        },
      });

      res.json({ user: updated });
    },

    async listReports(_req: AuthenticatedRequest, res: Response): Promise<void> {
      const reports = await prisma.abuseReport.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          reporter: { select: { id: true, username: true, displayName: true } },
          reportedUser: { select: { id: true, username: true, displayName: true, isSuspended: true } },
        },
      });
      res.json({ reports });
    },

    async updateReport(req: AuthenticatedRequest, res: Response): Promise<void> {
      const reportId = getParam(req, 'id');
      const input = req.body as z.infer<typeof AdminReportUpdateSchema>;
      const updated = await prisma.abuseReport.update({
        where: { id: reportId },
        data: {
          status: input.status,
          adminNote: input.adminNote || null,
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: req.auth!.sub,
          action: 'ADMIN_REPORT_UPDATED',
          targetType: 'AbuseReport',
          targetId: updated.id,
          metadata: input,
        },
      });
      res.json({ report: updated });
    },

    async listAuditLogs(_req: AuthenticatedRequest, res: Response): Promise<void> {
      const [auditLogs, securityEvents] = await Promise.all([
        prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { actor: { select: { username: true } } },
        }),
        prisma.securityEvent.findMany({
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { user: { select: { username: true } } },
        }),
      ]);
      res.json({ auditLogs, securityEvents });
    },
  };
}
