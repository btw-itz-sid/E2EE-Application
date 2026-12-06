import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Opens and initializes the SQLite database with WAL mode and strict schema.
 * Note: The server NEVER stores plaintext messages or unencrypted private keys.
 * @param {string} dbPath - File path or ':memory:' for tests.
 */
export function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT 'Encrypted & Ready',
      auth_hash TEXT NOT NULL,
      auth_salt TEXT NOT NULL,
      key_salt TEXT NOT NULL,
      bundle_iv TEXT NOT NULL,
      encrypted_key_bundle TEXT NOT NULL,
      ecdh_public_jwk TEXT NOT NULL,
      ecdsa_public_jwk TEXT NOT NULL,
      key_fingerprint TEXT NOT NULL,
      last_seen INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      signature TEXT NOT NULL,
      aad TEXT NOT NULL,
      sender_key_fingerprint TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_pair_time
      ON messages(sender_id, recipient_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_messages_recipient_status
      ON messages(recipient_id, status);
  `);

  // Safe migration for existing DB files created before bio column existed
  const userCols = db.prepare(`PRAGMA table_info(users)`).all();
  if (!userCols.some((c) => c.name === 'bio')) {
    db.exec(`ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT 'Encrypted & Ready';`);
  }

  const statements = {
    insertUser: db.prepare(`
      INSERT INTO users (
        id, username, display_name, auth_hash, auth_salt,
        key_salt, bundle_iv, encrypted_key_bundle,
        ecdh_public_jwk, ecdsa_public_jwk, key_fingerprint,
        last_seen, created_at
      ) VALUES (
        @id, @username, @displayName, @authHash, @authSalt,
        @keySalt, @bundleIv, @encryptedKeyBundle,
        @ecdhPublicJwk, @ecdsaPublicJwk, @keyFingerprint,
        @lastSeen, @createdAt
      )
    `),

    getUserByUsername: db.prepare(`
      SELECT * FROM users WHERE username = ?
    `),

    getUserById: db.prepare(`
      SELECT id, username, display_name, bio, ecdh_public_jwk, ecdsa_public_jwk, key_fingerprint, last_seen, created_at
      FROM users WHERE id = ?
    `),

    updateProfile: db.prepare(`
      UPDATE users SET display_name = @displayName, bio = @bio WHERE id = @id
    `),

    listOtherUsersWithUnread: db.prepare(`
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.bio,
        u.ecdh_public_jwk,
        u.ecdsa_public_jwk,
        u.key_fingerprint,
        u.last_seen,
        (
          SELECT COUNT(*)
          FROM messages m
          WHERE m.sender_id = u.id
            AND m.recipient_id = @currentUserId
            AND m.status != 'read'
        ) AS unread_count,
        (
          SELECT MAX(m.timestamp)
          FROM messages m
          WHERE (m.sender_id = u.id AND m.recipient_id = @currentUserId)
             OR (m.sender_id = @currentUserId AND m.recipient_id = u.id)
        ) AS last_message_at
      FROM users u
      WHERE u.id != @currentUserId
      ORDER BY COALESCE(last_message_at, 0) DESC, u.display_name ASC
    `),

    updateLastSeen: db.prepare(`
      UPDATE users SET last_seen = ? WHERE id = ?
    `),

    insertMessage: db.prepare(`
      INSERT INTO messages (
        id, sender_id, recipient_id, ciphertext, iv, signature, aad,
        sender_key_fingerprint, timestamp, status
      ) VALUES (
        @id, @senderId, @recipientId, @ciphertext, @iv, @signature, @aad,
        @senderKeyFingerprint, @timestamp, @status
      )
    `),

    getMessageById: db.prepare(`
      SELECT * FROM messages WHERE id = ?
    `),

    getConversationMessages: db.prepare(`
      SELECT *
      FROM messages
      WHERE (sender_id = @userId AND recipient_id = @peerId)
         OR (sender_id = @peerId AND recipient_id = @userId)
      ORDER BY timestamp ASC
      LIMIT @limit
    `),

    markConversationDelivered: db.prepare(`
      UPDATE messages
      SET status = 'delivered'
      WHERE recipient_id = @userId AND sender_id = @peerId AND status = 'sent'
    `),

    markConversationRead: db.prepare(`
      UPDATE messages
      SET status = 'read'
      WHERE recipient_id = @userId AND sender_id = @peerId AND status != 'read'
    `),

    markMessageStatus: db.prepare(`
      UPDATE messages
      SET status = @status
      WHERE id = @id AND recipient_id = @recipientId
    `),

    deleteMessageBySender: db.prepare(`
      DELETE FROM messages
      WHERE id = @id AND sender_id = @senderId
    `),
  };

  return {
    db,
    statements,
    close: () => db.close(),
  };
}
