# syntax=docker/dockerfile:1.7

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS base
WORKDIR /workspace
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable

FROM base AS deps
RUN apk add --no-cache --virtual .build-deps python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/orchestrator/package.json apps/orchestrator/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/display-sidecar-contracts/package.json packages/display-sidecar-contracts/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-orchestrator... --frozen-lockfile

FROM deps AS builder
COPY packages/core /workspace/packages/core
COPY packages/display-sidecar-contracts /workspace/packages/display-sidecar-contracts
RUN pnpm --filter @rebroid/core build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter rebroid-orchestrator deploy --prod /out
COPY apps/orchestrator /workspace/apps/orchestrator
WORKDIR /workspace/apps/orchestrator
RUN pnpm build

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /out/node_modules ./node_modules
COPY --from=builder /out/package.json ./package.json
COPY --from=builder /workspace/apps/orchestrator/dist/src ./dist/src
COPY apps/gapps-patcher/Dockerfile apps/gapps-patcher/run.sh /app/gapps-patcher/
COPY --chmod=755 apps/orchestrator/docker-entrypoint.sh /usr/local/bin/rebroid-orchestrator-entrypoint
RUN mkdir -p /app/data /app/uploads /app/secrets /app/workflow-secrets /run/rebroid-firewall \
  && chmod 700 /app/workflow-secrets \
  && chown node:node /app/data /app/uploads /app/secrets /app/workflow-secrets /run/rebroid-firewall
USER node
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD node -e "fetch('http://127.0.0.1:4100/health/live').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
ENTRYPOINT ["rebroid-orchestrator-entrypoint"]
CMD ["node", "dist/src/main.js"]
