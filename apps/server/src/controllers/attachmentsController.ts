import crypto from 'node:crypto';
import type { Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { getParam, type AuthenticatedRequest } from '../middleware/auth.js';
import type { BlobStorageService } from '../services/storage.js';
import { MAX_ATTACHMENT_BYTES } from '@cipherchat/shared';

export function createAttachmentsController(prisma: PrismaClient, storage: BlobStorageService) {
  return {
    async uploadEncryptedBlob(req: AuthenticatedRequest, res: Response): Promise<void> {
      const file = req.file;
      const conversationId = req.body?.conversationId as string;
      const nonce = req.body?.nonce as string;
      const sha256Ciphertext = req.body?.sha256Ciphertext as string;

      if (!file || !conversationId || !nonce || !sha256Ciphertext) {
        res.status(400).json({ error: 'Missing encrypted attachment file or metadata' });
        return;
      }

      if (file.size > MAX_ATTACHMENT_BYTES) {
        res.status(413).json({ error: 'Encrypted attachment exceeds 10 MB limit' });
        return;
      }

      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: req.auth!.sub } },
      });
      if (!member || member.removedAt) {
        res.status(403).json({ error: 'Not authorized to upload to this conversation' });
        return;
      }

      const computedSha = crypto.createHash('sha256').update(file.buffer).digest('hex');
      if (computedSha !== sha256Ciphertext) {
        res.status(400).json({ error: 'Ciphertext integrity SHA-256 mismatch' });
        return;
      }

      const storageKey = `${conversationId}/${crypto.randomUUID()}.enc`;
      await storage.putEncryptedBlob(storageKey, file.buffer);

      const attachment = await prisma.encryptedAttachment.create({
        data: {
          uploaderId: req.auth!.sub,
          storageKey,
          encryptedSize: file.size,
          sha256Ciphertext,
          nonce,
        },
      });

      res.status(201).json({ attachment });
    },

    async downloadEncryptedBlob(req: AuthenticatedRequest, res: Response): Promise<void> {
      const attachmentId = getParam(req, 'id');
      const attachment = await prisma.encryptedAttachment.findUnique({
        where: { id: attachmentId },
        include: { message: true },
      });

      if (!attachment) {
        res.status(404).json({ error: 'Encrypted attachment not found' });
        return;
      }

      if (attachment.message) {
        const member = await prisma.conversationMember.findUnique({
          where: {
            conversationId_userId: {
              conversationId: attachment.message.conversationId,
              userId: req.auth!.sub,
            },
          },
        });
        if (!member || (member.removedAt && attachment.createdAt > member.removedAt)) {
          res.status(403).json({ error: 'Access denied to this encrypted attachment' });
          return;
        }
      } else if (attachment.uploaderId !== req.auth!.sub) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }

      const bytes = await storage.getEncryptedBlob(attachment.storageKey);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-CipherChat-Notice', 'Encrypted-Blob-No-Server-Malware-Scan');
      res.send(bytes);
    },
  };
}
