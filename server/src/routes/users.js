import express from 'express';

export function createUsersRouter({ statements, isUserOnline }) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const rows = statements.listOtherUsersWithUnread.all({ currentUserId: req.user.id });
    const users = rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      bio: row.bio || 'Encrypted & Ready',
      ecdhPublicJwk: JSON.parse(row.ecdh_public_jwk),
      ecdsaPublicJwk: JSON.parse(row.ecdsa_public_jwk),
      keyFingerprint: row.key_fingerprint,
      online: isUserOnline(row.id),
      lastSeen: row.last_seen,
      unreadCount: Number(row.unread_count || 0),
      lastMessageAt: row.last_message_at || null,
    }));
    return res.json({ users });
  });

  router.get('/:id', (req, res) => {
    const row = statements.getUserById.get(req.params.id);
    if (!row) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({
      user: {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        bio: row.bio || 'Encrypted & Ready',
        ecdhPublicJwk: JSON.parse(row.ecdh_public_jwk),
        ecdsaPublicJwk: JSON.parse(row.ecdsa_public_jwk),
        keyFingerprint: row.key_fingerprint,
        online: isUserOnline(row.id),
        lastSeen: row.last_seen,
      },
    });
  });

  return router;
}
