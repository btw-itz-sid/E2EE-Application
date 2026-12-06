import { formatMessageRow } from './routes/messages.js';

export function setupSocketHandlers({ io, statements, onlineUsers }) {
  io.on('connection', (socket) => {
    const userId = socket.user.id;
    socket.join(`user:${userId}`);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    const wasOffline = onlineUsers.get(userId).size === 0;
    onlineUsers.get(userId).add(socket.id);

    const now = Date.now();
    statements.updateLastSeen.run(now, userId);

    if (wasOffline) {
      socket.broadcast.emit('presence:update', {
        userId,
        online: true,
        lastSeen: now,
      });
    }

    socket.on('message:send', (payload, ack) => {
      try {
        const {
          id,
          recipientId,
          ciphertext,
          iv,
          signature,
          aad,
          senderKeyFingerprint,
          timestamp,
        } = payload || {};

        if (
          typeof id !== 'string' ||
          typeof recipientId !== 'string' ||
          typeof ciphertext !== 'string' ||
          typeof iv !== 'string' ||
          typeof signature !== 'string' ||
          typeof aad !== 'string' ||
          typeof senderKeyFingerprint !== 'string' ||
          typeof timestamp !== 'number'
        ) {
          ack?.({ ok: false, error: 'Malformed encrypted message payload' });
          return;
        }

        if (recipientId === userId) {
          ack?.({ ok: false, error: 'Cannot send message to yourself' });
          return;
        }

        const recipient = statements.getUserById.get(recipientId);
        if (!recipient) {
          ack?.({ ok: false, error: 'Recipient not found' });
          return;
        }

        const recipientOnline = (onlineUsers.get(recipientId)?.size || 0) > 0;
        const status = recipientOnline ? 'delivered' : 'sent';

        statements.insertMessage.run({
          id,
          senderId: userId,
          recipientId,
          ciphertext,
          iv,
          signature,
          aad,
          senderKeyFingerprint,
          timestamp,
          status,
        });

        const stored = formatMessageRow(statements.getMessageById.get(id));

        io.to(`user:${recipientId}`).emit('message:new', stored);
        // Sync across sender's other open tabs/devices
        socket.to(`user:${userId}`).emit('message:new', stored);

        ack?.({ ok: true, message: stored });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Failed to store encrypted message' });
      }
    });

    socket.on('message:delivered', ({ messageId, senderId } = {}) => {
      if (typeof messageId !== 'string' || typeof senderId !== 'string') return;
      const result = statements.markMessageStatus.run({
        id: messageId,
        recipientId: userId,
        status: 'delivered',
      });
      if (result.changes > 0) {
        io.to(`user:${senderId}`).emit('message:status', {
          messageId,
          recipientId: userId,
          status: 'delivered',
        });
      }
    });

    socket.on('messages:read', ({ peerId } = {}) => {
      if (typeof peerId !== 'string') return;
      const result = statements.markConversationRead.run({
        userId,
        peerId,
      });
      if (result.changes > 0) {
        io.to(`user:${peerId}`).emit('messages:read', {
          readerId: userId,
          peerId,
        });
      }
    });

    socket.on('typing:start', ({ recipientId } = {}) => {
      if (typeof recipientId !== 'string') return;
      io.to(`user:${recipientId}`).emit('typing:update', {
        userId,
        isTyping: true,
      });
    });

    socket.on('typing:stop', ({ recipientId } = {}) => {
      if (typeof recipientId !== 'string') return;
      io.to(`user:${recipientId}`).emit('typing:update', {
        userId,
        isTyping: false,
      });
    });

    socket.on('disconnect', () => {
      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          const offlineAt = Date.now();
          statements.updateLastSeen.run(offlineAt, userId);
          socket.broadcast.emit('presence:update', {
            userId,
            online: false,
            lastSeen: offlineAt,
          });
        }
      }
    });
  });
}
