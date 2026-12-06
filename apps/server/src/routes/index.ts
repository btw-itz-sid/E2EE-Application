import express from 'express';
import multer from 'multer';
import type { PrismaClient } from '@prisma/client';
import type { Server as SocketIOServer } from 'socket.io';
import type { AppConfig } from '../config/env.js';
import type { CacheStore } from '../services/redis.js';
import type { BlobStorageService } from '../services/storage.js';
import {
  createAuthMiddleware,
  createRateLimiter,
  requireAdmin,
  validateBody,
} from '../middleware/auth.js';
import { createAuthController } from '../controllers/authController.js';
import { createUsersController } from '../controllers/usersController.js';
import { createConversationsController } from '../controllers/conversationsController.js';
import { createAttachmentsController } from '../controllers/attachmentsController.js';
import { createAdminController } from '../controllers/adminController.js';
import {
  AdminReportUpdateSchema,
  AdminUserActionSchema,
  CreateAbuseReportSchema,
  CreateDirectConversationSchema,
  CreateGroupSchema,
  EditEncryptedMessageSchema,
  EncryptedReactionSchema,
  ForgotPasswordSchema,
  LoginSchema,
  MAX_ATTACHMENT_BYTES,
  RegisterSchema,
  ResetPasswordSchema,
  SendEncryptedMessageSchema,
  UpdateGroupMembersSchema,
  UpdatePrivacySchema,
  UpdateProfileSchema,
  VerifyEmailSchema,
} from '@cipherchat/shared';
import { z } from 'zod';

const TwoFactorCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

export function createApiRouter(deps: {
  prisma: PrismaClient;
  config: AppConfig;
  cache: CacheStore;
  storage: BlobStorageService;
  io: SocketIOServer;
  dbMode: string;
}) {
  const { prisma, config, cache, storage, io, dbMode } = deps;
  const router = express.Router();

  const requireAuth = createAuthMiddleware(config, prisma, cache);
  const authRateLimit = createRateLimiter(cache, {
    prefix: 'auth',
    maxRequests: config.NODE_ENV === 'test' ? 500 : 30,
    windowSeconds: 60,
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_ATTACHMENT_BYTES },
  });

  const authCtrl = createAuthController(prisma, config, cache);
  const usersCtrl = createUsersController(prisma, cache);
  const convCtrl = createConversationsController(prisma, cache, io);
  const attachCtrl = createAttachmentsController(prisma, storage);
  const adminCtrl = createAdminController(prisma, cache, storage, dbMode);

  // Health Check
  router.get('/health', async (_req, res) => {
    const redisOk = await cache.ping();
    res.json({
      status: 'ok',
      service: 'cipherchat-server',
      database: dbMode,
      cache: cache.mode,
      redisHealthy: redisOk,
      storage: storage.mode,
      timestamp: new Date().toISOString(),
    });
  });

  // Authentication & 2FA
  router.post('/auth/register', authRateLimit, validateBody(RegisterSchema), authCtrl.register);
  router.post('/auth/login', authRateLimit, validateBody(LoginSchema), authCtrl.login);
  router.post('/auth/refresh', authCtrl.refresh);
  router.post('/auth/logout', requireAuth, authCtrl.logout);
  router.post('/auth/verify-email', validateBody(VerifyEmailSchema), authCtrl.verifyEmail);
  router.post(
    '/auth/forgot-password',
    authRateLimit,
    validateBody(ForgotPasswordSchema),
    authCtrl.forgotPassword
  );
  router.post(
    '/auth/reset-password',
    authRateLimit,
    validateBody(ResetPasswordSchema),
    authCtrl.resetPassword
  );
  router.get('/auth/me', requireAuth, authCtrl.me);
  router.post('/auth/2fa/setup', requireAuth, authCtrl.setupTwoFactor);
  router.post(
    '/auth/2fa/enable',
    requireAuth,
    validateBody(TwoFactorCodeSchema),
    authCtrl.enableTwoFactor
  );
  router.post('/auth/2fa/disable', requireAuth, authCtrl.disableTwoFactor);

  // Users, Contacts, Blocks, Sessions & Security Center
  router.patch('/users/profile', requireAuth, validateBody(UpdateProfileSchema), usersCtrl.updateProfile);
  router.patch('/users/privacy', requireAuth, validateBody(UpdatePrivacySchema), usersCtrl.updatePrivacy);
  router.get('/users/search', requireAuth, usersCtrl.searchUsers);
  router.post('/users/:targetId/block', requireAuth, usersCtrl.blockUser);
  router.delete('/users/:targetId/block', requireAuth, usersCtrl.unblockUser);

  router.get('/contacts', requireAuth, usersCtrl.listContacts);
  router.post('/contacts/requests', requireAuth, usersCtrl.sendContactRequest);
  router.post('/contacts/requests/:id/respond', requireAuth, usersCtrl.respondContactRequest);
  router.post('/contacts/:peerId/verify', requireAuth, usersCtrl.verifyContactKey);

  router.get('/sessions', requireAuth, usersCtrl.listSessions);
  router.delete('/sessions/:sessionId', requireAuth, usersCtrl.revokeSession);
  router.get('/security/overview', requireAuth, usersCtrl.securityOverview);

  router.get('/notifications', requireAuth, usersCtrl.listNotifications);
  router.post('/notifications/:id/read', requireAuth, usersCtrl.markNotificationRead);

  // Conversations, Groups & Encrypted Messages
  router.get('/conversations', requireAuth, convCtrl.listConversations);
  router.post(
    '/conversations/direct',
    requireAuth,
    validateBody(CreateDirectConversationSchema),
    convCtrl.createOrGetDirect
  );
  router.post(
    '/conversations/groups',
    requireAuth,
    validateBody(CreateGroupSchema),
    convCtrl.createGroup
  );
  router.patch(
    '/conversations/groups/:id/members',
    requireAuth,
    validateBody(UpdateGroupMembersSchema),
    convCtrl.updateGroupMembers
  );
  router.post('/conversations/groups/:id/leave', requireAuth, convCtrl.leaveGroup);
  router.get('/conversations/:id/envelopes', requireAuth, convCtrl.getGroupEnvelopes);
  router.patch('/conversations/:id/preferences', requireAuth, convCtrl.updatePreferences);
  router.get('/conversations/:id/messages', requireAuth, convCtrl.listMessages);
  router.post('/conversations/:id/read', requireAuth, convCtrl.markConversationRead);

  router.post(
    '/messages',
    requireAuth,
    validateBody(SendEncryptedMessageSchema),
    convCtrl.sendMessage
  );
  router.patch(
    '/messages/:id',
    requireAuth,
    validateBody(EditEncryptedMessageSchema),
    convCtrl.editMessage
  );
  router.delete('/messages/:id', requireAuth, convCtrl.deleteMessage);
  router.patch('/messages/:id/pin', requireAuth, convCtrl.togglePinMessage);
  router.post(
    '/messages/:id/reactions',
    requireAuth,
    validateBody(EncryptedReactionSchema),
    convCtrl.upsertReaction
  );

  // Encrypted Attachments
  router.post(
    '/attachments/upload',
    requireAuth,
    upload.single('file'),
    attachCtrl.uploadEncryptedBlob
  );
  router.get('/attachments/:id', requireAuth, attachCtrl.downloadEncryptedBlob);

  // Abuse Reports & Admin Dashboard
  router.post(
    '/reports',
    requireAuth,
    validateBody(CreateAbuseReportSchema),
    adminCtrl.submitAbuseReport
  );
  router.get('/admin/overview', requireAuth, requireAdmin, adminCtrl.overview);
  router.get('/admin/users', requireAuth, requireAdmin, adminCtrl.listUsers);
  router.patch(
    '/admin/users/:id',
    requireAuth,
    requireAdmin,
    validateBody(AdminUserActionSchema),
    adminCtrl.updateUser
  );
  router.get('/admin/reports', requireAuth, requireAdmin, adminCtrl.listReports);
  router.patch(
    '/admin/reports/:id',
    requireAuth,
    requireAdmin,
    validateBody(AdminReportUpdateSchema),
    adminCtrl.updateReport
  );
  router.get('/admin/audit-logs', requireAuth, requireAdmin, adminCtrl.listAuditLogs);

  return router;
}
