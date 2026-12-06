FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/crypto/package.json ./packages/crypto/
COPY apps/web/package.json ./apps/web/

RUN npm ci --workspace=@cipherchat/shared --workspace=@cipherchat/crypto --workspace=@cipherchat/web --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/crypto ./packages/crypto
COPY apps/web ./apps/web

ARG BACKEND_INTERNAL_URL=http://server:4000
ENV BACKEND_INTERNAL_URL=$BACKEND_INTERNAL_URL

RUN npm run build --workspace=@cipherchat/shared && npm run build --workspace=@cipherchat/crypto && npm run build --workspace=@cipherchat/web

EXPOSE 3000
CMD ["npm", "run", "start", "--workspace=@cipherchat/web"]
