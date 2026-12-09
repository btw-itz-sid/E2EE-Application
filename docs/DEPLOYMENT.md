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

## Temporary Public Demo (Windows)

Run `npm run demo` from the project root. This builds the app, downloads the official Cloudflare Tunnel executable into `.demo/` if needed, and starts the frontend, backend, and an HTTPS Quick Tunnel in the background. Ports 3000 and 4000 must be free. The generated public URL is printed and saved in `.demo/url.txt`.

Keep the computer awake and connected to the internet. Anyone with the link can open the demo. Stop all three demo processes with `npm run demo:stop`. Starting again generates a new URL ([Cloudflare Quick Tunnel documentation](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)).

The demo uses production cookies, random local secrets, and a separate database and encrypted attachment directory under the Git-ignored `.demo/` directory. Existing development data is not used. Register two fresh accounts in separate browsers or on separate devices, then start a direct chat by username. Use `/cipherlab` for the interactive encryption presentation without registration. Accounts and encrypted blobs persist locally between demo runs; browser private keys belong to the URL where they were generated, so register fresh accounts after the URL changes to demonstrate messaging reliably.

Logs are in `.demo/*.stdout.log` and `.demo/*.stderr.log`. After a successful build, `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/demo.ps1 -SkipBuild` can restart the demo without rebuilding.

## 2. Docker Compose (PostgreSQL + Redis + MinIO S3 + Server + Web)

```bash
docker compose up --build
```
- Frontend: `http://localhost:3000`
- Backend API & Socket.IO: `http://localhost:4000`
- MinIO Console: `http://localhost:9001`

---

## 3. Cloud Deployment Architecture

### Free Render Demo (frontend + API + PostgreSQL)

The root `Dockerfile` builds the current monorepo. `scripts/start-cloud.mjs` applies Prisma migrations, starts the API privately on port 4000, and starts Next.js on the host-provided `PORT`. `/api` and `/socket.io` share the frontend's HTTPS origin; `RENDER_EXTERNAL_URL` supplies the allowed origin automatically.

Create a Blueprint from `render.yaml`. It explicitly selects a free web service and a free PostgreSQL database in Singapore. Render generates the JWT and TOTP secrets; the cloud launcher converts Render's base64 TOTP secret to the app's expected hex format. Configure the health check as `/api/health`. The database's public connection access is disabled; the app uses its internal connection string.

`BLOB_STORAGE_DRIVER=postgres` persists encrypted attachment bytes in PostgreSQL, so files survive free-service restarts alongside users and messages. The database only receives ciphertext. Existing local and S3 storage modes remain available. The local temporary demo database is not copied to the cloud: register fresh demo accounts at the new URL.

Free Render services sleep after 15 idle minutes and may take about a minute to wake. The free PostgreSQL database expires after 30 days, and free service hours/bandwidth/build quotas apply. This is demo hosting; see [Render's current free plan limits](https://render.com/docs/free). No paid resources are specified in the Blueprint.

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
