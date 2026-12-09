import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Server as SocketIOServer } from 'socket.io';
import type { AppConfig } from './config/env.js';
import { createDatabase } from './db/prisma.js';
import { createCacheStore } from './services/redis.js';
import { createBlobStorage } from './services/storage.js';
import { createApiRouter } from './routes/index.js';
import { setupSocketServer } from './socket/handlers.js';

export async function createCipherChatServer(config: AppConfig, options?: { memoryDb?: boolean }) {
  const db = await createDatabase(config, Boolean(options?.memoryDb));
  const cache = createCacheStore(config.REDIS_URL);
  const storage = createBlobStorage(config, db.prisma);

  const app = express();
  const server = http.createServer(app);

  const corsOptions = {
    origin: config.CLIENT_ORIGIN === '*' ? true : config.CLIENT_ORIGIN.split(','),
    credentials: true,
  };

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );
  app.use(cors(corsOptions));
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const io = new SocketIOServer(server, {
    cors: corsOptions,
    maxHttpBufferSize: 2 * 1024 * 1024,
  });

  setupSocketServer(io, db.prisma, config, cache);

  app.use(
    '/api',
    createApiRouter({
      prisma: db.prisma,
      config,
      cache,
      storage,
      io,
      dbMode: db.mode,
    })
  );

  // Safe error handler (never leaks plaintext, keys, or stack traces in prod)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (config.NODE_ENV !== 'production') {
      console.error('[CipherChat Server Error]', err.message);
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return {
    app,
    server,
    io,
    prisma: db.prisma,
    cache,
    storage,
    dbMode: db.mode,
    close: async () => {
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
      await cache.close();
      await db.close();
    },
  };
}
