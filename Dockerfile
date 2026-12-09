FROM node:22-bookworm-slim
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/crypto/package.json ./packages/crypto/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/
COPY prisma ./prisma
RUN npm ci --include=dev

COPY packages ./packages
COPY apps ./apps
COPY scripts/start-cloud.mjs ./scripts/start-cloud.mjs
ENV BACKEND_INTERNAL_URL=http://127.0.0.1:4000
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run prisma:generate && npm run build
COPY scripts/recover-demo-migration.mjs ./scripts/recover-demo-migration.mjs

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["node", "scripts/start-cloud.mjs"]
