import type { Server as SocketIOServer, Socket } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/env.js';
import type { CacheStore } from '../services/redis.js';
import { verifyAccessToken, type AccessTokenPayload } from '../services/security.js';
import { SendEncryptedMessageSchema } from '@cipherchat/shared';

interface AuthedSocket extends Socket {
  auth?: AccessTokenPayload;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    out[k] = v;
  }
  return out;
}

export function setupSocketServer(
  io: SocketIOServer,
  prisma: PrismaClient,
  config: AppConfig,
  cache: CacheStore
): void {
  io.use(async (socket: AuthedSocket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        cookies.cc_access;
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const payload = verifyAccessToken(token, config);
      const revoked = await cache.get(`revoked:session:${payload.sessionId}`);
      if (revoked) {
        return next(new Error('Session revoked'));
      }
      socket.auth = payload;
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', async (socket: AuthedSocket) => {
    const auth = socket.auth!;
    const userId = auth.sub;

    socket.join(`user:${userId}`);
    await cache.sadd(`presence:sockets:${userId}`, socket.id);
    await cache.sadd('presence:online_users', userId);
    await prisma.user.update({
      where: { id: userId },
      data: { lastSeenAt: new Date() },
    }).catch(() => {});

    // Join all active conversation rooms for this user
    const memberships = await prisma.conversationMember.findMany({
      where: { userId, removedAt: null },
      select: { conversationId: true },
    });
    for (const m of memberships) {
      socket.join(`conv:${m.conversationId}`);
    }

    socket.broadcast.emit('presence:update', {
      userId,
      online: true,
      lastSeenAt: new Date().toISOString(),
    });

    socket.on('conversation:join', async ({ conversationId }: { conversationId?: string }) => {
      if (!conversationId) return;
      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId } },
      });
      if (member && !member.removedAt) {
        socket.join(`conv:${conversationId}`);
      }
    });

    socket.on('typing:start', async ({ conversationId }: { conversationId?: string }) => {
      if (!conversationId) return;
      const [member, user] = await Promise.all([
        prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        }),
        prisma.user.findUnique({
          where: { id: userId },
          select: { typingIndicatorsEnabled: true },
        }),
      ]);
      if (!member || member.removedAt || !user?.typingIndicatorsEnabled) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: true,
      });
    });

    socket.on('typing:stop', async ({ conversationId }: { conversationId?: string }) => {
      if (!conversationId) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: false,
      });
    });

    socket.on('message:send', async (rawPayload: unknown, ack?: (resp: unknown) => void) => {
      try {
        const parsed = SendEncryptedMessageSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'Malformed encrypted message envelope' });
          return;
        }
        const input = parsed.data;

        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId: input.conversationId, userId } },
        });
        if (!member || member.removedAt) {
          ack?.({ ok: false, error: 'Not authorized in this conversation' });
          return;
        }

        const dup = await prisma.encryptedMessage.findUnique({
          where: {
            senderId_clientMessageId: { senderId: userId, clientMessageId: input.clientMessageId },
          },
        });
        if (dup) {
          ack?.({ ok: false, error: 'Duplicate or replayed clientMessageId' });
          return;
        }

        const message = await prisma.$transaction(async (tx) => {
          const created = await tx.encryptedMessage.create({
            data: {
              conversationId: input.conversationId,
              senderId: userId,
              senderPublicKeyId: input.senderPublicKeyId,
              clientMessageId: input.clientMessageId,
              messageType: input.messageType,
              ciphertext: input.ciphertext,
              nonce: input.nonce,
              signature: input.signature || null,
              aad: input.aad,
              encryptionVersion: input.encryptionVersion,
              groupKeyEpoch: input.groupKeyEpoch ?? null,
              replyToMessageId: input.replyToMessageId ?? null,
            },
          });

          if (input.attachmentId) {
            await tx.encryptedAttachment.updateMany({
              where: { id: input.attachmentId, uploaderId: userId, messageId: null },
              data: { messageId: created.id },
            });
          }

          await tx.conversation.update({
            where: { id: input.conversationId },
            data: { lastMessageAt: created.createdAt },
          });

          await tx.conversationMember.updateMany({
            where: {
              conversationId: input.conversationId,
              userId: { not: userId },
              removedAt: null,
            },
            data: { unreadCount: { increment: 1 } },
          });

          return tx.encryptedMessage.findUniqueOrThrow({
            where: { id: created.id },
            include: {
              sender: { select: { id: true, username: true, displayName: true } },
              senderPublicKey: true,
              receipts: true,
              reactions: true,
              attachments: true,
            },
          });
        });

        io.to(`conv:${input.conversationId}`).emit('message:new', message);
        ack?.({ ok: true, message });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Message relay failed' });
      }
    });

    socket.on(
      'message:delivered',
      async ({ messageId, conversationId }: { messageId?: string; conversationId?: string }) => {
        if (!messageId || !conversationId) return;
        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId } },
        });
        if (!member || member.removedAt) return;

        await prisma.messageReceipt.upsert({
          where: { messageId_userId: { messageId, userId } },
          update: { status: 'DELIVERED' },
          create: { messageId, userId, status: 'DELIVERED' },
        });

        socket.to(`conv:${conversationId}`).emit('message:receipt', {
          messageId,
          conversationId,
          userId,
          status: 'DELIVERED',
        });
      }
    );

    socket.on('disconnect', async () => {
      await cache.srem(`presence:sockets:${userId}`, socket.id);
      const remaining = await cache.smembers(`presence:sockets:${userId}`);
      if (remaining.length === 0) {
        await cache.srem('presence:online_users', userId);
        const now = new Date();
        await prisma.user
          .update({ where: { id: userId }, data: { lastSeenAt: now } })
          .catch(() => {});
        socket.broadcast.emit('presence:update', {
          userId,
          online: false,
          lastSeenAt: now.toISOString(),
        });
      }
    });
  });
}
