import jwt from 'jsonwebtoken';

/**
 * Verifies a Bearer JWT and attaches `req.user` (`{ id, username }`).
 */
export function createAuthMiddleware(jwtSecret) {
  return function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Missing authentication token' });
    }
    try {
      const payload = jwt.verify(token, jwtSecret);
      req.user = { id: payload.sub, username: payload.username };
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

/**
 * Verifies Socket.IO handshake auth token (`socket.handshake.auth.token`).
 */
export function createSocketAuthMiddleware(jwtSecret) {
  return function socketAuth(socket, next) {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }
    try {
      const payload = jwt.verify(token, jwtSecret);
      socket.user = { id: payload.sub, username: payload.username };
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  };
}
