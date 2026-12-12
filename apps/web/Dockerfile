# syntax=docker/dockerfile:1.7

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS base
WORKDIR /workspace
ENV NEXT_TELEMETRY_DISABLED=1
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable

FROM base AS deps
RUN apk add --no-cache libc6-compat python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/orchestrator-contracts/package.json packages/orchestrator-contracts/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-web... --frozen-lockfile

FROM deps AS builder
WORKDIR /workspace/apps/web
# Workspace packages are symlinked; Next compiles @rebroid/core from source.
COPY packages/core /workspace/packages/core
COPY packages/orchestrator-contracts /workspace/packages/orchestrator-contracts
COPY apps/web ./
RUN --mount=type=cache,target=/workspace/apps/web/.next/cache \
  pnpm build

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3101
ENV AUTH_TRUST_HOST=true
RUN apk add --no-cache libc6-compat openssl su-exec
COPY --from=builder /workspace/apps/web/.next/standalone ./
COPY --from=builder /workspace/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /workspace/apps/web/public ./apps/web/public
COPY --chmod=755 apps/web/docker-entrypoint.sh /usr/local/bin/rebroid-web-entrypoint
RUN mkdir -p /app/data /app/secrets /app/apps/web/.next/cache \
  && chown node:node /app/data /app/apps/web/.next/cache
EXPOSE 3101
# Probes the unauthenticated liveness route on the configured port.
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health', { redirect: 'manual', signal: AbortSignal.timeout(4000) }).then(r=>{if(r.status!==200)process.exit(1)}).catch(()=>process.exit(1))"
ENTRYPOINT ["rebroid-web-entrypoint"]
CMD ["node", "apps/web/server.js"]
