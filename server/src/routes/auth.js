import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';

function isValidPublicEcJwk(jwk) {
  return (
    jwk &&
    typeof jwk === 'object' &&
    jwk.kty === 'EC' &&
    jwk.crv === 'P-256' &&
    typeof jwk.x === 'string' &&
    typeof jwk.y === 'string' &&
    !('d' in jwk) // Never accept private key material on the server
  );
}

function computeKeyFingerprint(ecdhJwk, ecdsaJwk) {
  const canonical = JSON.stringify({
    ecdh: { kty: ecdhJwk.kty, crv: ecdhJwk.crv, x: ecdhJwk.x, y: ecdhJwk.y },
    ecdsa: { kty: ecdsaJwk.kty, crv: ecdsaJwk.crv, x: ecdsaJwk.x, y: ecdsaJwk.y },
  });
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

function hashAuthSecret(authSecret, saltHex) {
  return crypto.scryptSync(authSecret, saltHex, 64).toString('hex');
}

function formatPublicUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio || 'Encrypted & Ready',
    ecdhPublicJwk: JSON.parse(row.ecdh_public_jwk),
    ecdsaPublicJwk: JSON.parse(row.ecdsa_public_jwk),
    keyFingerprint: row.key_fingerprint,
    lastSeen: row.last_seen,
    createdAt: row.created_at,
  };
}

export function createAuthRouter({ statements, config, requireAuth, onUserRegistered, onUserUpdated }) {
  const router = express.Router();

  router.post('/register', (req, res) => {
    const {
      username,
      displayName,
      authSecret,
      keySalt,
      bundleIv,
      encryptedKeyBundle,
      ecdhPublicJwk,
      ecdsaPublicJwk,
    } = req.body || {};

    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanDisplayName = typeof displayName === 'string' ? displayName.trim() : '';

    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(cleanUsername)) {
      return res.status(400).json({
        error: 'Username must be 3-24 characters (letters, numbers, _, ., -)',
      });
    }
    if (cleanDisplayName.length < 1 || cleanDisplayName.length > 40) {
      return res.status(400).json({ error: 'Display name must be 1-40 characters' });
    }
    if (typeof authSecret !== 'string' || authSecret.length < 16) {
      return res.status(400).json({ error: 'Invalid client-derived auth secret' });
    }
    if (
      typeof keySalt !== 'string' ||
      typeof bundleIv !== 'string' ||
      typeof encryptedKeyBundle !== 'string' ||
      !keySalt ||
      !bundleIv ||
      !encryptedKeyBundle
    ) {
      return res.status(400).json({ error: 'Missing encrypted key bundle parameters' });
    }
    if (!isValidPublicEcJwk(ecdhPublicJwk) || !isValidPublicEcJwk(ecdsaPublicJwk)) {
      return res.status(400).json({
        error: 'Invalid P-256 public keys (or private key field detected)',
      });
    }

    const existing = statements.getUserByUsername.get(cleanUsername);
    if (existing) {
      return res.status(409).json({ error: 'Username is already taken' });
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const authSalt = crypto.randomBytes(16).toString('hex');
    const authHash = hashAuthSecret(authSecret, authSalt);
    const keyFingerprint = computeKeyFingerprint(ecdhPublicJwk, ecdsaPublicJwk);

    statements.insertUser.run({
      id,
      username: cleanUsername,
      displayName: cleanDisplayName,
      authHash,
      authSalt,
      keySalt,
      bundleIv,
      encryptedKeyBundle,
      ecdhPublicJwk: JSON.stringify(ecdhPublicJwk),
      ecdsaPublicJwk: JSON.stringify(ecdsaPublicJwk),
      keyFingerprint,
      lastSeen: now,
      createdAt: now,
    });

    const token = jwt.sign({ sub: id, username: cleanUsername }, config.jwtSecret, {
      expiresIn: '7d',
    });

    const created = statements.getUserById.get(id);
    const publicUser = formatPublicUser(created);
    onUserRegistered?.(publicUser);
    return res.status(201).json({
      token,
      user: publicUser,
    });
  });

  // Returns the user's client-side PBKDF2 keySalt (or a deterministic fake salt to prevent enumeration)
  router.post('/login-params', (req, res) => {
    const cleanUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    if (!cleanUsername) {
      return res.status(400).json({ error: 'Username is required' });
    }
    const user = statements.getUserByUsername.get(cleanUsername);
    if (user) {
      return res.json({ keySalt: user.key_salt });
    }
    const fakeSalt = crypto
      .createHmac('sha256', config.saltPepper)
      .update(cleanUsername.toLowerCase())
      .digest()
      .subarray(0, 16)
      .toString('base64');
    return res.json({ keySalt: fakeSalt });
  });

  router.post('/login', (req, res) => {
    const cleanUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const authSecret = req.body?.authSecret;

    if (!cleanUsername || typeof authSecret !== 'string') {
      return res.status(400).json({ error: 'Username and authSecret are required' });
    }

    const user = statements.getUserByUsername.get(cleanUsername);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const candidateHash = hashAuthSecret(authSecret, user.auth_salt);
    const valid = crypto.timingSafeEqual(
      Buffer.from(candidateHash, 'hex'),
      Buffer.from(user.auth_hash, 'hex')
    );

    if (!valid) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const now = Date.now();
    statements.updateLastSeen.run(now, user.id);

    const token = jwt.sign({ sub: user.id, username: user.username }, config.jwtSecret, {
      expiresIn: '7d',
    });

    return res.json({
      token,
      user: formatPublicUser({ ...user, last_seen: now }),
      keySalt: user.key_salt,
      bundleIv: user.bundle_iv,
      encryptedKeyBundle: user.encrypted_key_bundle,
    });
  });

  router.get('/me', requireAuth, (req, res) => {
    const user = statements.getUserById.get(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ user: formatPublicUser(user) });
  });

  router.patch('/profile', requireAuth, (req, res) => {
    const cleanDisplayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const cleanBio =
      typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 80) : 'Encrypted & Ready';

    if (cleanDisplayName.length < 1 || cleanDisplayName.length > 40) {
      return res.status(400).json({ error: 'Display name must be 1-40 characters' });
    }

    statements.updateProfile.run({
      id: req.user.id,
      displayName: cleanDisplayName,
      bio: cleanBio || 'Encrypted & Ready',
    });

    const updated = formatPublicUser(statements.getUserById.get(req.user.id));
    onUserUpdated?.(updated);
    return res.json({ user: updated });
  });

  return router;
}
