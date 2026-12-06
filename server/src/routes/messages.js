import express from 'express';

export function formatMessageRow(row) {
  return {
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    ciphertext: row.ciphertext,
    iv: row.iv,
    signature: row.signature,
    aad: row.aad,
    senderKeyFingerprint: row.sender_key_fingerprint,
    timestamp: row.timestamp,
    status: row.status,
  };
}

export function createMessagesRouter({ statements, io }) {
  const router = express.Router();

  router.get('/:peerId', (req, res) => {
    const peer = statements.getUserById.get(req.params.peerId);
    if (!peer) {
      return res.status(404).json({ error: 'Peer user not found' });
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
    const rows = statements.getConversationMessages.all({
      userId: req.user.id,
      peerId: req.params.peerId,
      limit,
    });

    return res.json({
      messages: rows.map(formatMessageRow),
    });
  });

  router.post('/:peerId/read', (req, res) => {
    const peer = statements.getUserById.get(req.params.peerId);
    if (!peer) {
      return res.status(404).json({ error: 'Peer user not found' });
    }

    const result = statements.markConversationRead.run({
      userId: req.user.id,
      peerId: req.params.peerId,
    });

    if (result.changes > 0 && io) {
      io.to(`user:${req.params.peerId}`).emit('messages:read', {
        readerId: req.user.id,
        peerId: req.params.peerId,
      });
    }

    return res.json({ updated: result.changes });
  });

  router.delete('/:messageId', (req, res) => {
    const existing = statements.getMessageById.get(req.params.messageId);
    if (!existing) {
      return res.status(404).json({ error: 'Message not found' });
    }
    if (existing.sender_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the sender can delete this message' });
    }

    const result = statements.deleteMessageBySender.run({
      id: req.params.messageId,
      senderId: req.user.id,
    });

    if (result.changes > 0 && io) {
      const payload = {
        id: existing.id,
        senderId: existing.sender_id,
        recipientId: existing.recipient_id,
      };
      io.to(`user:${existing.recipient_id}`).emit('message:deleted', payload);
      io.to(`user:${existing.sender_id}`).emit('message:deleted', payload);
    }

    return res.json({ deleted: result.changes > 0 });
  });

  return router;
}
