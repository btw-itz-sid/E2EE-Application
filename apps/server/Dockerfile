FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/crypto/package.json ./packages/crypto/
COPY apps/server/package.json ./apps/server/
COPY prisma ./prisma/

RUN npm ci --workspace=@cipherchat/shared --workspace=@cipherchat/server --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

RUN npx prisma generate --schema=prisma/schema.prisma
RUN npm run build --workspace=@cipherchat/shared && npm run build --workspace=@cipherchat/server

EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema=prisma/schema.prisma && npm run start --workspace=@cipherchat/server"]
