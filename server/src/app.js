import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import { createDatabase } from './db.js';
import { createAuthMiddleware, createSocketAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createUsersRouter } from './routes/users.js';
import { createMessagesRouter } from './routes/messages.js';
import { setupSocketHandlers } from './socket.js';

export function createApp(customConfig) {
  const dbHandle = createDatabase(customConfig.dbPath);
  const { statements } = dbHandle;

  const app = express();
  const server = http.createServer(app);

  const corsOptions = {
    origin: customConfig.clientOrigin === '*' ? true : customConfig.clientOrigin,
    credentials: true,
  };

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '6mb' }));

  const io = new SocketIOServer(server, {
    cors: corsOptions,
    maxHttpBufferSize: 6e6,
  });

  const onlineUsers = new Map();
  const isUserOnline = (userId) => (onlineUsers.get(userId)?.size || 0) > 0;

  const requireAuth = createAuthMiddleware(customConfig.jwtSecret);
  io.use(createSocketAuthMiddleware(customConfig.jwtSecret));

  setupSocketHandlers({ io, statements, onlineUsers });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', e2ee: 'ECDH-P256 + HKDF-SHA256 + AES-256-GCM + ECDSA-P256' });
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      statements,
      config: customConfig,
      requireAuth,
      onUserRegistered: (user) => {
        io.emit('users:new', user);
      },
      onUserUpdated: (user) => {
        io.emit('users:updated', user);
      },
    })
  );
  app.use('/api/users', requireAuth, createUsersRouter({ statements, isUserOnline }));
  app.use('/api/messages', requireAuth, createMessagesRouter({ statements, io }));

  app.use((err, _req, res, _next) => {
    console.error('[server error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return {
    app,
    server,
    io,
    dbHandle,
    close: () =>
      new Promise((resolve) => {
        io.close(() => {
          dbHandle.close();
          resolve();
        });
      }),
  };
}
