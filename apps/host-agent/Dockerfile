# syntax=docker/dockerfile:1.7

# The agent that runs on a host, next to its libvirt daemon and container engine, and dials Rebroid.
# Build from the repository root: docker build -f apps/host-agent/Dockerfile .

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build
WORKDIR /workspace
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/host-agent/package.json apps/host-agent/package.json
COPY packages/agent-protocol/package.json packages/agent-protocol/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/engine-adapter/package.json packages/engine-adapter/package.json
COPY packages/libvirt-adapter/package.json packages/libvirt-adapter/package.json
COPY packages/libvirt-rpc/package.json packages/libvirt-rpc/package.json
COPY packages/rfb/package.json packages/rfb/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-host-agent... --frozen-lockfile
COPY packages/agent-protocol /workspace/packages/agent-protocol
COPY packages/core /workspace/packages/core
COPY packages/engine-adapter /workspace/packages/engine-adapter
COPY packages/libvirt-adapter /workspace/packages/libvirt-adapter
COPY packages/libvirt-rpc /workspace/packages/libvirt-rpc
COPY packages/rfb /workspace/packages/rfb
RUN pnpm --filter @rebroid/core build
RUN pnpm --filter @rebroid/libvirt-rpc build
RUN pnpm --filter @rebroid/rfb build
RUN pnpm --filter @rebroid/agent-protocol build
RUN pnpm --filter @rebroid/engine-adapter build
RUN pnpm --filter @rebroid/libvirt-adapter build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter rebroid-host-agent deploy --prod /out
COPY apps/host-agent/tsconfig.json apps/host-agent/tsconfig.build.json /workspace/apps/host-agent/
COPY apps/host-agent/src /workspace/apps/host-agent/src
WORKDIR /workspace/apps/host-agent
RUN pnpm build

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS runner
ENV NODE_ENV=production
RUN apk add --no-cache tini
WORKDIR /opt/rebroid-agent
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /workspace/apps/host-agent/dist ./dist

# The release this image was built from, shown for the host in Rebroid. Set
# last so a new version reuses every earlier layer.
ARG REBROID_VERSION=dev
ENV REBROID_VERSION=$REBROID_VERSION

# Runs as root: the sockets of libvirt and QEMU are root's on most distributions.
ENTRYPOINT ["/sbin/tini", "--", "node", "dist/index.js"]
