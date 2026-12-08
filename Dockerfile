# syntax=docker/dockerfile:1.7
# Production multi-stage Dockerfile for @vendly/api (pnpm monorepo).
# Build from the repository root:
#   docker build -t verndly-api .

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache openssl libc6-compat && \
    corepack enable && \
    corepack prepare pnpm@9.15.4 --activate

# ---------------------------------------------------------------------------
# Stage 1: Install full workspace dependencies for @vendly/api and build
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

# Copy only workspace manifests first for optimal Docker layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/gh-phone/package.json ./packages/gh-phone/package.json

RUN pnpm install --frozen-lockfile --filter @vendly/api...

# Copy API source, Prisma schema/migrations, and shared packages
COPY apps/api ./apps/api
COPY packages/gh-phone ./packages/gh-phone

# Dummy URL only for `prisma generate` (no DB connection made during build)
ENV DIRECT_URL="postgresql://build:build@localhost:5432/build"
RUN pnpm --filter @vendly/api exec prisma generate && \
    pnpm --filter @vendly/api run build

# Strip devDependencies while preserving the generated Prisma client in .pnpm
RUN pnpm prune --prod

# ---------------------------------------------------------------------------
# Stage 2: Minimal non-root runtime image
# ---------------------------------------------------------------------------
FROM node:22-alpine AS runner
RUN apk add --no-cache openssl libc6-compat

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=1000

# Preserve monorepo relative paths required at runtime:
#   - /app/packages/gh-phone/index.cjs (loaded from dist/common/gh-phone.js)
#   - /app/apps/api/prisma/migrations/*.sql (auto-applied by PrismaService on boot)
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/gh-phone ./packages/gh-phone
COPY --from=builder --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/api/prisma ./apps/api/prisma

WORKDIR /app/apps/api
USER node

EXPOSE 1000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/ >/dev/null 2>&1 || exit 1

CMD ["node", "dist/main.js"]
