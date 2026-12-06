# CipherChat

**Private by design. Secure by default.**

A full-stack End-to-End Encrypted (E2EE) messaging application built with **Next.js App Router (TypeScript)**, **Express + Socket.IO**, **PostgreSQL (Prisma ORM)**, **Redis**, **S3-compatible object storage**, and the browser **Web Crypto API**.

---

## Monorepo Architecture

- `apps/web` — Next.js App Router frontend (Tailwind CSS, Framer Motion, Zustand, TanStack Query, Lucide icons)
- `apps/server` — Express + TypeScript + Socket.IO backend (Zod validation, Argon2id, HTTP-only JWT cookies, RBAC, Helmet CSP)
- `packages/crypto` — Client-side Web Crypto API engine (`ECDH P-256`, `HKDF-SHA256`, `AES-256-GCM`, `ECDSA P-256`, Safety Numbers, Group Epoch Keys, File Encryption)
- `packages/shared` — Shared Zod schemas and TypeScript contracts
- `prisma` — Normalized 18-model PostgreSQL schema, SQL migrations, and demo seed script
- `tests` — Vitest + Supertest integration tests and Playwright E2E tests
- `docs` — System architecture diagrams, threat model, deployment guide, and capstone report

---

## Quick Start (Local Zero-Docker Development)

```bash
# 1. Install workspace dependencies
npm install

# 2. Generate Prisma Client & build workspace libraries
npm run prisma:generate
npm run build --workspace=@cipherchat/shared
npm run build --workspace=@cipherchat/crypto

# 3. Optional: Seed fictional demo accounts
npm run db:seed

# 4. Run Express/Socket.IO server (port 4000) & Next.js frontend (port 3000)
npm run dev
```

Or run everything with Docker Compose (PostgreSQL + Redis + MinIO + Server + Web):

```bash
docker compose up --build
```

---

## Verification Commands

```bash
npm run typecheck
npm test
npm run build
```

---

## Documentation

- [System Architecture & Mermaid Diagrams](./docs/ARCHITECTURE.md)
- [Threat Model & Security Limitations](./docs/THREAT_MODEL.md)
- [Deployment & Local Setup Guide](./docs/DEPLOYMENT.md)
- [Final-Year Capstone Project Report](./docs/PROJECT_REPORT.md)
