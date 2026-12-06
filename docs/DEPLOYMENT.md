# CipherChat Local Setup & Production Deployment Guide

## 1. Local Development (Zero-Docker Embedded Mode)

Prerequisites: **Node.js 22+** and **npm**.

```bash
# 1. Install all monorepo workspace dependencies
npm install

# 2. Generate Prisma Client
npm run prisma:generate

# 3. Build shared & client-crypto workspace packages
npm run build --workspace=@cipherchat/shared
npm run build --workspace=@cipherchat/crypto

# 4. (Optional) Seed fictional demo accounts
npm run db:seed

# 5. Start Express/Socket.IO backend (port 4000) & Next.js frontend (port 3000)
npm run dev
```

Demo seed credentials (when `npm run db:seed` is run):
- `alice_demo` / `alice@cipherchat.demo` — `CipherUser!2026`
- `bob_demo` / `bob@cipherchat.demo` — `CipherUser!2026`
- `cipher_admin` / `admin@cipherchat.demo` — `CipherAdmin!2026` (`ADMIN` role)

> In local zero-Docker mode (`USE_EMBEDDED_PG=true`), `@cipherchat/server` automatically starts an embedded PGlite PostgreSQL engine and applies `prisma/migrations/0001_init/migration.sql`.

---

## 2. Docker Compose (PostgreSQL + Redis + MinIO S3 + Server + Web)

```bash
docker compose up --build
```
- Frontend: `http://localhost:3000`
- Backend API & Socket.IO: `http://localhost:4000`
- MinIO Console: `http://localhost:9001`

---

## 3. Cloud Deployment Architecture

### Database — Neon (PostgreSQL)
1. Create a Neon project and copy the pooled/direct `DATABASE_URL`.
2. Run migrations:
   ```bash
   npx prisma migrate deploy --schema=prisma/schema.prisma
   ```

### Cache & Presence — Redis (Upstash / Managed Redis)
- Set `REDIS_URL=rediss://...` on the backend service.

### Object Storage — S3-Compatible (AWS S3 / Cloudflare R2 / MinIO)
- Create a private bucket (`cipherchat-blobs`) and set `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

### Backend — Render (Persistent Node.js Web Service)
- Build Command: `npm ci && npx prisma generate --schema=prisma/schema.prisma && npm run build --workspace=@cipherchat/shared && npm run build --workspace=@cipherchat/server`
- Start Command: `npx prisma migrate deploy --schema=prisma/schema.prisma && npm run start --workspace=@cipherchat/server`
- Set `USE_EMBEDDED_PG=false`, `NODE_ENV=production`, `CLIENT_ORIGIN=https://<your-vercel-domain>`, strong 64-char `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `TOTP_ENCRYPTION_KEY`.

### Frontend — Vercel (Next.js App Router)
- Root Directory: `.` (monorepo root) or configure build command: `npm run build --workspace=@cipherchat/shared && npm run build --workspace=@cipherchat/crypto && npm run build --workspace=@cipherchat/web`
- Set `BACKEND_INTERNAL_URL=https://<your-render-backend>` and `NEXT_PUBLIC_SOCKET_URL=https://<your-render-backend>`.
