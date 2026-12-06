import type { Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { getParam, type AuthenticatedRequest } from '../middleware/auth.js';
import type { CacheStore } from '../services/redis.js';
import type { UpdatePrivacySchema, UpdateProfileSchema } from '@cipherchat/shared';
import type { z } from 'zod';

export function createUsersController(prisma: PrismaClient, cache: CacheStore) {
  return {
    async updateProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
      const data = req.body as z.infer<typeof UpdateProfileSchema>;
      const user = await prisma.user.update({
        where: { id: req.auth!.sub },
        data: {
          ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
          ...(data.bio !== undefined ? { bio: data.bio } : {}),
          ...(data.statusText !== undefined ? { statusText: data.statusText } : {}),
          ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
        },
        select: {
          id: true,
          username: true,
          displayName: true,
          bio: true,
          statusText: true,
          avatarUrl: true,
          role: true,
        },
      });
      res.json({ user });
    },

    async updatePrivacy(req: AuthenticatedRequest, res: Response): Promise<void> {
      const data = req.body as z.infer<typeof UpdatePrivacySchema>;
      const user = await prisma.user.update({
        where: { id: req.auth!.sub },
        data: {
          ...(data.lastSeenVisibility !== undefined
            ? { lastSeenVisibility: data.lastSeenVisibility }
            : {}),
          ...(data.readReceiptsEnabled !== undefined
            ? { readReceiptsEnabled: data.readReceiptsEnabled }
            : {}),
          ...(data.typingIndicatorsEnabled !== undefined
            ? { typingIndicatorsEnabled: data.typingIndicatorsEnabled }
            : {}),
        },
        select: {
          id: true,
          lastSeenVisibility: true,
          readReceiptsEnabled: true,
          typingIndicatorsEnabled: true,
        },
      });
      res.json({ privacy: user });
    },

    async searchUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const myId = req.auth!.sub;

      const blocks = await prisma.blockedUser.findMany({
        where: { OR: [{ blockerId: myId }, { blockedId: myId }] },
      });
      const excludedIds = new Set<string>([myId]);
      for (const b of blocks) {
        excludedIds.add(b.blockerId === myId ? b.blockedId : b.blockerId);
      }

      const users = await prisma.user.findMany({
        where: {
          id: { notIn: Array.from(excludedIds) },
          isSuspended: false,
          ...(q
            ? {
                OR: [
                  { username: { contains: q, mode: 'insensitive' } },
                  { displayName: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        take: 30,
        orderBy: { displayName: 'asc' },
        select: {
          id: true,
          username: true,
          displayName: true,
          bio: true,
          statusText: true,
          avatarUrl: true,
          role: true,
          lastSeenVisibility: true,
          lastSeenAt: true,
          publicKeys: {
            where: { isActive: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });

      const onlineIds = new Set(await cache.smembers('presence:online_users'));

      res.json({
        users: users.map((u) => ({
          id: u.id,
          username: u.username,
          displayName: u.displayName,
          bio: u.bio,
          statusText: u.statusText,
          avatarUrl: u.avatarUrl,
          role: u.role,
          online: u.lastSeenVisibility === 'NOBODY' ? false : onlineIds.has(u.id),
          lastSeenAt: u.lastSeenVisibility === 'NOBODY' ? null : u.lastSeenAt,
          activePublicKey: u.publicKeys[0] ?? null,
        })),
      });
    },

    async listContacts(req: AuthenticatedRequest, res: Response): Promise<void> {
      const myId = req.auth!.sub;
      const [contacts, incomingRequests, outgoingRequests, blocked] = await Promise.all([
        prisma.contact.findMany({
          where: { ownerId: myId },
          include: {
            peer: {
              select: {
                id: true,
                username: true,
                displayName: true,
                bio: true,
                statusText: true,
                avatarUrl: true,
                lastSeenVisibility: true,
                lastSeenAt: true,
                publicKeys: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
              },
            },
          },
        }),
        prisma.contactRequest.findMany({
          where: { receiverId: myId, status: 'PENDING' },
          include: {
            sender: {
              select: { id: true, username: true, displayName: true, avatarUrl: true, bio: true },
            },
          },
        }),
        prisma.contactRequest.findMany({
          where: { senderId: myId, status: 'PENDING' },
          include: {
            receiver: {
              select: { id: true, username: true, displayName: true, avatarUrl: true, bio: true },
            },
          },
        }),
        prisma.blockedUser.findMany({
          where: { blockerId: myId },
          include: {
            blocked: { select: { id: true, username: true, displayName: true } },
          },
        }),
      ]);

      const onlineIds = new Set(await cache.smembers('presence:online_users'));

      res.json({
        contacts: contacts.map((c) => {
          const activeKey = c.peer.publicKeys[0] ?? null;
          return {
            id: c.id,
            peerId: c.peerId,
            nickname: c.nickname,
            verifiedKeyFp: c.verifiedKeyFp,
            verifiedAt: c.verifiedAt,
            keyChanged: Boolean(c.verifiedKeyFp && activeKey && c.verifiedKeyFp !== activeKey.fingerprint),
            peer: {
              id: c.peer.id,
              username: c.peer.username,
              displayName: c.peer.displayName,
              bio: c.peer.bio,
              statusText: c.peer.statusText,
              avatarUrl: c.peer.avatarUrl,
              online: c.peer.lastSeenVisibility === 'NOBODY' ? false : onlineIds.has(c.peer.id),
              lastSeenAt: c.peer.lastSeenVisibility === 'NOBODY' ? null : c.peer.lastSeenAt,
              activePublicKey: activeKey,
            },
          };
        }),
        incomingRequests,
        outgoingRequests,
        blockedUsers: blocked,
      });
    },

    async sendContactRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
      const receiverId = req.body?.receiverId as string;
      const myId = req.auth!.sub;
      if (!receiverId || receiverId === myId) {
        res.status(400).json({ error: 'Invalid receiverId' });
        return;
      }

      const blocked = await prisma.blockedUser.findFirst({
        where: {
          OR: [
            { blockerId: myId, blockedId: receiverId },
            { blockerId: receiverId, blockedId: myId },
          ],
        },
      });
      if (blocked) {
        res.status(403).json({ error: 'Cannot send contact request due to block rules' });
        return;
      }

      const existingContact = await prisma.contact.findUnique({
        where: { ownerId_peerId: { ownerId: myId, peerId: receiverId } },
      });
      if (existingContact) {
        res.status(409).json({ error: 'Already in your contacts' });
        return;
      }

      const request = await prisma.contactRequest.upsert({
        where: { senderId_receiverId: { senderId: myId, receiverId } },
        update: { status: 'PENDING' },
        create: { senderId: myId, receiverId, status: 'PENDING' },
      });

      await prisma.notification.create({
        data: {
          userId: receiverId,
          type: 'CONTACT_REQUEST',
          title: 'New Contact Request',
          body: `@${req.auth!.username} sent you a contact request`,
          metadata: { requestId: request.id, senderId: myId },
        },
      });

      res.status(201).json({ request });
    },

    async respondContactRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
      const requestId = getParam(req, 'id');
      const action = req.body?.action as 'ACCEPT' | 'REJECT';
      const myId = req.auth!.sub;

      const reqRecord = await prisma.contactRequest.findUnique({ where: { id: requestId } });
      if (!reqRecord || reqRecord.receiverId !== myId || reqRecord.status !== 'PENDING') {
        res.status(404).json({ error: 'Pending contact request not found' });
        return;
      }

      if (action === 'ACCEPT') {
        await prisma.$transaction(async (tx) => {
          await tx.contactRequest.update({
            where: { id: requestId },
            data: { status: 'ACCEPTED' },
          });
          await tx.contact.upsert({
            where: { ownerId_peerId: { ownerId: myId, peerId: reqRecord.senderId } },
            update: {},
            create: { ownerId: myId, peerId: reqRecord.senderId },
          });
          await tx.contact.upsert({
            where: { ownerId_peerId: { ownerId: reqRecord.senderId, peerId: myId } },
            update: {},
            create: { ownerId: reqRecord.senderId, peerId: myId },
          });
        });
        res.json({ status: 'ACCEPTED' });
        return;
      }

      await prisma.contactRequest.update({
        where: { id: requestId },
        data: { status: 'REJECTED' },
      });
      res.json({ status: 'REJECTED' });
    },

    async verifyContactKey(req: AuthenticatedRequest, res: Response): Promise<void> {
      const peerId = getParam(req, 'peerId');
      const fingerprint = req.body?.fingerprint as string;
      const verified = Boolean(req.body?.verified);
      const myId = req.auth!.sub;

      if (verified && (!fingerprint || typeof fingerprint !== 'string')) {
        res.status(400).json({ error: 'Public key fingerprint is required to mark verified' });
        return;
      }

      const contact = await prisma.contact.upsert({
        where: { ownerId_peerId: { ownerId: myId, peerId } },
        update: {
          verifiedKeyFp: verified ? fingerprint : null,
          verifiedAt: verified ? new Date() : null,
        },
        create: {
          ownerId: myId,
          peerId,
          verifiedKeyFp: verified ? fingerprint : null,
          verifiedAt: verified ? new Date() : null,
        },
      });

      await prisma.securityEvent.create({
        data: {
          userId: myId,
          eventType: verified ? 'CONTACT_KEY_VERIFIED' : 'CONTACT_KEY_UNVERIFIED',
          severity: 'INFO',
          details: { peerId, fingerprint: verified ? fingerprint : null },
        },
      });

      res.json({ contact });
    },

    async blockUser(req: AuthenticatedRequest, res: Response): Promise<void> {
      const targetId = getParam(req, 'targetId');
      const myId = req.auth!.sub;
      if (targetId === myId) {
        res.status(400).json({ error: 'Cannot block yourself' });
        return;
      }
      await prisma.blockedUser.upsert({
        where: { blockerId_blockedId: { blockerId: myId, blockedId: targetId } },
        update: {},
        create: { blockerId: myId, blockedId: targetId },
      });
      res.json({ blocked: true });
    },

    async unblockUser(req: AuthenticatedRequest, res: Response): Promise<void> {
      const targetId = getParam(req, 'targetId');
      await prisma.blockedUser.deleteMany({
        where: { blockerId: req.auth!.sub, blockedId: targetId },
      });
      res.json({ blocked: false });
    },

    async listSessions(req: AuthenticatedRequest, res: Response): Promise<void> {
      const sessions = await prisma.userSession.findMany({
        where: { userId: req.auth!.sub, revokedAt: null, expiresAt: { gt: new Date() } },
        include: { device: true },
        orderBy: { lastUsedAt: 'desc' },
      });
      res.json({
        currentSessionId: req.auth!.sessionId,
        sessions,
      });
    },

    async revokeSession(req: AuthenticatedRequest, res: Response): Promise<void> {
      const sessionId = getParam(req, 'sessionId');
      const updated = await prisma.userSession.updateMany({
        where: { id: sessionId, userId: req.auth!.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (updated.count > 0) {
        await cache.set(`revoked:session:${sessionId}`, '1', 900);
        await prisma.securityEvent.create({
          data: {
            userId: req.auth!.sub,
            eventType: 'SESSION_REVOKED',
            severity: 'INFO',
            details: { sessionId },
          },
        });
      }
      res.json({ revoked: updated.count > 0 });
    },

    async securityOverview(req: AuthenticatedRequest, res: Response): Promise<void> {
      const myId = req.auth!.sub;
      const [user, devices, publicKeys, sessions, contacts, events] = await Promise.all([
        prisma.user.findUnique({
          where: { id: myId },
          select: {
            id: true,
            emailVerified: true,
            twoFactorEnabled: true,
            lastSeenVisibility: true,
            readReceiptsEnabled: true,
            typingIndicatorsEnabled: true,
          },
        }),
        prisma.device.findMany({ where: { userId: myId }, orderBy: { lastActiveAt: 'desc' } }),
        prisma.publicKey.findMany({ where: { userId: myId }, orderBy: { createdAt: 'desc' } }),
        prisma.userSession.findMany({
          where: { userId: myId, revokedAt: null, expiresAt: { gt: new Date() } },
          include: { device: true },
          orderBy: { lastUsedAt: 'desc' },
        }),
        prisma.contact.findMany({
          where: { ownerId: myId },
          include: {
            peer: {
              select: {
                id: true,
                username: true,
                displayName: true,
                publicKeys: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
              },
            },
          },
        }),
        prisma.securityEvent.findMany({
          where: { userId: myId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ]);

      const verifiedContacts = contacts.filter((c) => c.verifiedKeyFp && !c.peer.publicKeys[0]?.fingerprint ? true : c.verifiedKeyFp && c.verifiedKeyFp === c.peer.publicKeys[0]?.fingerprint);
      const keyChangedAlerts = contacts.filter(
        (c) =>
          c.verifiedKeyFp &&
          c.peer.publicKeys[0] &&
          c.verifiedKeyFp !== c.peer.publicKeys[0].fingerprint
      );
      const unverifiedContacts = contacts.filter((c) => !c.verifiedKeyFp);

      res.json({
        user,
        currentDeviceId: req.auth!.deviceId,
        currentSessionId: req.auth!.sessionId,
        devices,
        publicKeys,
        sessions,
        verificationSummary: {
          verifiedCount: verifiedContacts.length,
          unverifiedCount: unverifiedContacts.length,
          keyChangedAlerts: keyChangedAlerts.map((c) => ({
            peerId: c.peerId,
            username: c.peer.username,
            displayName: c.peer.displayName,
            expectedFingerprint: c.verifiedKeyFp,
            currentFingerprint: c.peer.publicKeys[0]?.fingerprint ?? null,
          })),
        },
        recentEvents: events,
      });
    },

    async listNotifications(req: AuthenticatedRequest, res: Response): Promise<void> {
      const notifications = await prisma.notification.findMany({
        where: { userId: req.auth!.sub },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });
      res.json({ notifications });
    },

    async markNotificationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
      await prisma.notification.updateMany({
        where: { id: getParam(req, 'id'), userId: req.auth!.sub },
        data: { readAt: new Date() },
      });
      res.json({ ok: true });
    },
  };
}
