FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS builder
WORKDIR /workspace
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/firewall-agent/package.json apps/firewall-agent/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-firewall-agent... --frozen-lockfile
COPY packages/core /workspace/packages/core
RUN pnpm --filter @rebroid/core build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter rebroid-firewall-agent deploy --prod /out
COPY apps/firewall-agent/tsconfig.json apps/firewall-agent/tsconfig.build.json /workspace/apps/firewall-agent/
COPY apps/firewall-agent/src /workspace/apps/firewall-agent/src
WORKDIR /workspace/apps/firewall-agent
RUN pnpm build

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
RUN apk add --no-cache iptables ip6tables nftables curl
WORKDIR /app
COPY --from=builder /out/node_modules ./node_modules
COPY --from=builder /out/package.json ./package.json
COPY --from=builder /workspace/apps/firewall-agent/dist ./dist
RUN mkdir -p /run/rebroid-firewall
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD curl --fail --unix-socket /run/rebroid-firewall/agent.sock http://localhost/v1/health || exit 1
CMD ["node", "dist/index.js"]
