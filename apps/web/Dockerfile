# syntax=docker/dockerfile:1.7

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS base
WORKDIR /workspace
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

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

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS runner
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
