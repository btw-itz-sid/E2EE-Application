import type { Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { Server as SocketIOServer } from 'socket.io';
import { getParam, type AuthenticatedRequest } from '../middleware/auth.js';
import type { CacheStore } from '../services/redis.js';
import type {
  CreateDirectConversationSchema,
  CreateGroupSchema,
  EditEncryptedMessageSchema,
  EncryptedReactionSchema,
  SendEncryptedMessageSchema,
  UpdateGroupMembersSchema,
} from '@cipherchat/shared';
import type { z } from 'zod';

export function createConversationsController(
  prisma: PrismaClient,
  cache: CacheStore,
  io?: SocketIOServer
) {
  return {
    async listConversations(req: AuthenticatedRequest, res: Response): Promise<void> {
      const myId = req.auth!.sub;
      const memberships = await prisma.conversationMember.findMany({
        where: { userId: myId, removedAt: null },
        include: {
          conversation: {
            include: {
              members: {
                where: { removedAt: null },
                include: {
                  user: {
                    select: {
                      id: true,
                      username: true,
                      displayName: true,
                      avatarUrl: true,
                      bio: true,
                      statusText: true,
                      lastSeenVisibility: true,
                      lastSeenAt: true,
                      publicKeys: {
                        where: { isActive: true },
                        orderBy: { createdAt: 'desc' },
                        take: 1,
                      },
                    },
                  },
                },
              },
              messages: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                include: { attachments: true },
              },
            },
          },
        },
        orderBy: { conversation: { lastMessageAt: 'desc' } },
      });

      const onlineIds = new Set(await cache.smembers('presence:online_users'));

      const conversations = memberships.map((m) => {
        const conv = m.conversation;
        return {
          id: conv.id,
          type: conv.type,
          name: conv.name,
          description: conv.description,
          avatarUrl: conv.avatarUrl,
          currentKeyEpoch: conv.currentKeyEpoch,
          lastMessageAt: conv.lastMessageAt,
          isArchived: m.isArchived,
          isMuted: m.isMuted,
          unreadCount: m.unreadCount,
          myRole: m.role,
          members: conv.members.map((cm) => ({
            userId: cm.userId,
            role: cm.role,
            user: {
              id: cm.user.id,
              username: cm.user.username,
              displayName: cm.user.displayName,
              avatarUrl: cm.user.avatarUrl,
              bio: cm.user.bio,
              statusText: cm.user.statusText,
              online: cm.user.lastSeenVisibility === 'NOBODY' ? false : onlineIds.has(cm.user.id),
              lastSeenAt: cm.user.lastSeenVisibility === 'NOBODY' ? null : cm.user.lastSeenAt,
              activePublicKey: cm.user.publicKeys[0] ?? null,
            },
          })),
          latestMessage: conv.messages[0] ?? null,
        };
      });

      res.json({ conversations });
    },

    async createOrGetDirect(req: AuthenticatedRequest, res: Response): Promise<void> {
      const { peerId } = req.body as z.infer<typeof CreateDirectConversationSchema>;
      const myId = req.auth!.sub;
      if (peerId === myId) {
        res.status(400).json({ error: 'Cannot start a direct conversation with yourself' });
        return;
      }

      const blocked = await prisma.blockedUser.findFirst({
        where: {
          OR: [
            { blockerId: myId, blockedId: peerId },
            { blockerId: peerId, blockedId: myId },
          ],
        },
      });
      if (blocked) {
        res.status(403).json({ error: 'Conversation blocked' });
        return;
      }

      const peer = await prisma.user.findUnique({ where: { id: peerId } });
      if (!peer || peer.isSuspended) {
        res.status(404).json({ error: 'Peer user not found' });
        return;
      }

      const directPairKey = [myId, peerId].sort().join(':');
      let conversation = await prisma.conversation.findUnique({
        where: { directPairKey },
      });

      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            type: 'DIRECT',
            directPairKey,
            creatorId: myId,
            members: {
              create: [
                { userId: myId, role: 'MEMBER' },
                { userId: peerId, role: 'MEMBER' },
              ],
            },
          },
        });
      }

      res.status(201).json({ conversation });
    },

    async createGroup(req: AuthenticatedRequest, res: Response): Promise<void> {
      const input = req.body as z.infer<typeof CreateGroupSchema>;
      const myId = req.auth!.sub;
      const uniqueMemberIds = Array.from(new Set([myId, ...input.memberIds]));

      const group = await prisma.$transaction(async (tx) => {
        const conv = await tx.conversation.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            type: 'GROUP',
            name: input.name,
            description: input.description || null,
            creatorId: myId,
            currentKeyEpoch: 1,
            members: {
              create: uniqueMemberIds.map((uid) => ({
                userId: uid,
                role: uid === myId ? 'ADMIN' : 'MEMBER',
                minKeyEpoch: 1,
              })),
            },
          },
        });

        for (const env of input.keyEnvelopes) {
          if (!uniqueMemberIds.includes(env.recipientUserId)) continue;
          await tx.groupKeyEnvelope.create({
            data: {
              conversationId: conv.id,
              groupKeyEpoch: 1,
              recipientUserId: env.recipientUserId,
              recipientDeviceId: env.recipientDeviceId || null,
              senderPublicKeyId: env.senderPublicKeyId,
              wrappedKeyCiphertext: env.wrappedKeyCiphertext,
              nonce: env.nonce,
              aad: env.aad,
            },
          });
        }

        return conv;
      });

      for (const uid of uniqueMemberIds) {
        io?.to(`user:${uid}`).emit('group:created', { conversationId: group.id });
      }

      res.status(201).json({ conversation: group });
    },

    async updateGroupMembers(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const input = req.body as z.infer<typeof UpdateGroupMembersSchema>;
      const myId = req.auth!.sub;

      const adminMember = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: myId } },
        include: { conversation: true },
      });

      if (!adminMember || adminMember.removedAt || adminMember.role !== 'ADMIN') {
        res.status(403).json({ error: 'Only active group admins can manage membership' });
        return;
      }

      if (input.newKeyEpoch <= adminMember.conversation.currentKeyEpoch) {
        res.status(400).json({ error: 'Group key epoch must advance strictly on membership change' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        if (input.removeUserIds.length > 0) {
          await tx.conversationMember.updateMany({
            where: {
              conversationId,
              userId: { in: input.removeUserIds.filter((id) => id !== myId) },
              removedAt: null,
            },
            data: { removedAt: new Date() },
          });
        }

        for (const addId of input.addUserIds) {
          await tx.conversationMember.upsert({
            where: { conversationId_userId: { conversationId, userId: addId } },
            update: { removedAt: null, minKeyEpoch: input.newKeyEpoch },
            create: {
              conversationId,
              userId: addId,
              role: 'MEMBER',
              minKeyEpoch: input.newKeyEpoch,
            },
          });
        }

        await tx.conversation.update({
          where: { id: conversationId },
          data: { currentKeyEpoch: input.newKeyEpoch },
        });

        const activeMembers = await tx.conversationMember.findMany({
          where: { conversationId, removedAt: null },
          select: { userId: true },
        });
        const activeSet = new Set(activeMembers.map((m) => m.userId));

        for (const env of input.keyEnvelopes) {
          // Security rule: NEVER store new epoch key envelopes for removed members
          if (!activeSet.has(env.recipientUserId)) continue;
          await tx.groupKeyEnvelope.create({
            data: {
              conversationId,
              groupKeyEpoch: input.newKeyEpoch,
              recipientUserId: env.recipientUserId,
              recipientDeviceId: env.recipientDeviceId || null,
              senderPublicKeyId: env.senderPublicKeyId,
              wrappedKeyCiphertext: env.wrappedKeyCiphertext,
              nonce: env.nonce,
              aad: env.aad,
            },
          });
        }
      });

      io?.to(`conv:${conversationId}`).emit('group:key_rotated', {
        conversationId,
        newKeyEpoch: input.newKeyEpoch,
      });

      res.json({ ok: true, currentKeyEpoch: input.newKeyEpoch });
    },

    async leaveGroup(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const myId = req.auth!.sub;
      await prisma.conversationMember.updateMany({
        where: { conversationId, userId: myId, removedAt: null },
        data: { removedAt: new Date() },
      });
      res.json({ left: true });
    },

    async getGroupEnvelopes(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const myId = req.auth!.sub;

      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: myId } },
      });
      if (!member) {
        res.status(403).json({ error: 'Not a member of this conversation' });
        return;
      }

      const envelopes = await prisma.groupKeyEnvelope.findMany({
        where: {
          conversationId,
          recipientUserId: myId,
          groupKeyEpoch: { gte: member.minKeyEpoch },
        },
        orderBy: { groupKeyEpoch: 'asc' },
      });

      // Attach sender ECDH public key so recipient can unwrap pairwise envelope
      const senderKeyIds = Array.from(new Set(envelopes.map((e) => e.senderPublicKeyId)));
      const senderKeys = await prisma.publicKey.findMany({
        where: { id: { in: senderKeyIds } },
      });
      const keyMap = new Map(senderKeys.map((k) => [k.id, k]));

      res.json({
        envelopes: envelopes.map((e) => ({
          ...e,
          senderPublicKey: keyMap.get(e.senderPublicKeyId) ?? null,
        })),
      });
    },

    async updatePreferences(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const myId = req.auth!.sub;
      const { isArchived, isMuted } = req.body as { isArchived?: boolean; isMuted?: boolean };

      const updated = await prisma.conversationMember.updateMany({
        where: { conversationId, userId: myId },
        data: {
          ...(typeof isArchived === 'boolean' ? { isArchived } : {}),
          ...(typeof isMuted === 'boolean' ? { isMuted } : {}),
        },
      });
      if (updated.count === 0) {
        res.status(404).json({ error: 'Conversation membership not found' });
        return;
      }
      res.json({ ok: true });
    },

    async listMessages(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const myId = req.auth!.sub;
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const before = typeof req.query.before === 'string' ? new Date(req.query.before) : null;

      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: myId } },
      });
      if (!member) {
        res.status(403).json({ error: 'Access denied: not a conversation member' });
        return;
      }

      // If removed from a group, block access to messages created after removal
      const createdAtFilter: { lt?: Date; lte?: Date } = {};
      if (before && !Number.isNaN(before.getTime())) {
        createdAtFilter.lt = before;
      }
      if (member.removedAt) {
        createdAtFilter.lte =
          createdAtFilter.lt && createdAtFilter.lt < member.removedAt
            ? createdAtFilter.lt
            : member.removedAt;
      }

      const messages = await prisma.encryptedMessage.findMany({
        where: {
          conversationId,
          ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: {
          sender: { select: { id: true, username: true, displayName: true } },
          senderPublicKey: true,
          receipts: true,
          reactions: true,
          attachments: true,
        },
      });

      res.json({ messages: messages.reverse() });
    },

    async sendMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
      const input = req.body as z.infer<typeof SendEncryptedMessageSchema>;
      const myId = req.auth!.sub;

      const member = await prisma.conversationMember.findUnique({
        where: {
          conversationId_userId: {
            conversationId: input.conversationId,
            userId: myId,
          },
        },
        include: { conversation: true },
      });

      if (!member || member.removedAt) {
        res.status(403).json({ error: 'Not an active member of this conversation' });
        return;
      }

      // Duplicate / replay protection
      const existingDup = await prisma.encryptedMessage.findUnique({
        where: {
          senderId_clientMessageId: {
            senderId: myId,
            clientMessageId: input.clientMessageId,
          },
        },
      });
      if (existingDup) {
        res.status(409).json({ error: 'Duplicate or replayed clientMessageId detected' });
        return;
      }

      const message = await prisma.$transaction(async (tx) => {
        const created = await tx.encryptedMessage.create({
          data: {
            conversationId: input.conversationId,
            senderId: myId,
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
            where: { id: input.attachmentId, uploaderId: myId, messageId: null },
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
            userId: { not: myId },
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

      io?.to(`conv:${input.conversationId}`).emit('message:new', message);
      res.status(201).json({ message });
    },

    async editMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
      const messageId = getParam(req, 'id');
      const input = req.body as z.infer<typeof EditEncryptedMessageSchema>;
      const existing = await prisma.encryptedMessage.findUnique({ where: { id: messageId } });
      if (!existing || existing.senderId !== req.auth!.sub || existing.deletedAt) {
        res.status(403).json({ error: 'Cannot edit this message' });
        return;
      }
      const updated = await prisma.encryptedMessage.update({
        where: { id: messageId },
        data: {
          ciphertext: input.ciphertext,
          nonce: input.nonce,
          signature: input.signature || existing.signature,
          aad: input.aad,
          editedAt: new Date(),
        },
      });
      io?.to(`conv:${existing.conversationId}`).emit('message:edited', updated);
      res.json({ message: updated });
    },

    async deleteMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
      const messageId = getParam(req, 'id');
      const existing = await prisma.encryptedMessage.findUnique({ where: { id: messageId } });
      if (!existing || existing.senderId !== req.auth!.sub) {
        res.status(403).json({ error: 'Only the sender can delete this message' });
        return;
      }
      const updated = await prisma.encryptedMessage.update({
        where: { id: messageId },
        data: {
          ciphertext: '[deleted]',
          deletedAt: new Date(),
        },
      });
      io?.to(`conv:${existing.conversationId}`).emit('message:deleted', {
        id: updated.id,
        conversationId: existing.conversationId,
        deletedAt: updated.deletedAt,
      });
      res.json({ deleted: true });
    },

    async togglePinMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
      const messageId = getParam(req, 'id');
      const msg = await prisma.encryptedMessage.findUnique({ where: { id: messageId } });
      if (!msg) {
        res.status(404).json({ error: 'Message not found' });
        return;
      }
      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId: msg.conversationId, userId: req.auth!.sub } },
      });
      if (!member || member.removedAt) {
        res.status(403).json({ error: 'Not authorized' });
        return;
      }
      const updated = await prisma.encryptedMessage.update({
        where: { id: messageId },
        data: { isPinned: !msg.isPinned },
      });
      io?.to(`conv:${msg.conversationId}`).emit('message:pinned', {
        id: updated.id,
        conversationId: msg.conversationId,
        isPinned: updated.isPinned,
      });
      res.json({ isPinned: updated.isPinned });
    },

    async upsertReaction(req: AuthenticatedRequest, res: Response): Promise<void> {
      const messageId = getParam(req, 'id');
      const input = req.body as z.infer<typeof EncryptedReactionSchema>;
      const msg = await prisma.encryptedMessage.findUnique({ where: { id: messageId } });
      if (!msg) {
        res.status(404).json({ error: 'Message not found' });
        return;
      }
      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId: msg.conversationId, userId: req.auth!.sub } },
      });
      if (!member || member.removedAt) {
        res.status(403).json({ error: 'Not authorized' });
        return;
      }

      const reaction = await prisma.messageReaction.upsert({
        where: { messageId_userId: { messageId, userId: req.auth!.sub } },
        update: { encryptedTag: input.encryptedTag, nonce: input.nonce, aad: input.aad },
        create: {
          messageId,
          userId: req.auth!.sub,
          encryptedTag: input.encryptedTag,
          nonce: input.nonce,
          aad: input.aad,
        },
      });
      io?.to(`conv:${msg.conversationId}`).emit('message:reaction', {
        conversationId: msg.conversationId,
        reaction,
      });
      res.json({ reaction });
    },

    async markConversationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
      const conversationId = getParam(req, 'id');
      const myId = req.auth!.sub;
      await prisma.conversationMember.updateMany({
        where: { conversationId, userId: myId },
        data: { unreadCount: 0 },
      });
      const msgs = await prisma.encryptedMessage.findMany({
        where: { conversationId, senderId: { not: myId } },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      for (const m of msgs) {
        await prisma.messageReceipt.upsert({
          where: { messageId_userId: { messageId: m.id, userId: myId } },
          update: { status: 'READ' },
          create: { messageId: m.id, userId: myId, status: 'READ' },
        });
      }
      io?.to(`conv:${conversationId}`).emit('conversation:read', {
        conversationId,
        readerId: myId,
      });
      res.json({ ok: true });
    },
  };
}
