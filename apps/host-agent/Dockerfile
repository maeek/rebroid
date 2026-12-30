# syntax=docker/dockerfile:1.7

# The agent that runs on a host, next to its libvirt daemon and container engine, and dials Rebroid.
# Build from the repository root: docker build -f apps/host-agent/Dockerfile .

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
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

# Encodes the screens of virtual machines as H.264 (packages/libvirt-adapter/screen-encoder).
# The same stage is in the Dockerfile of the app image.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS screen-encoder
ADD --checksum=sha256:1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder/build-ffmpeg.sh /build/
RUN sh /build/build-ffmpeg.sh /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder/build.sh packages/libvirt-adapter/screen-encoder/screen-encoder.c /build/
RUN sh /build/build.sh /rebroid-screen-encoder

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runner
ENV NODE_ENV=production
# What the screen encoder runs with: x264, and the drivers of AMD and Intel GPUs, which
# are most of it. A layer of its own, so an update does not bring them again.
RUN apk add --no-cache intel-media-driver libva mesa-va-gallium x264-libs
RUN apk add --no-cache tini
WORKDIR /opt/rebroid-agent
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /workspace/apps/host-agent/dist ./dist
COPY --from=screen-encoder /rebroid-screen-encoder /usr/local/bin/rebroid-screen-encoder

# The release this image was built from, shown for the host in Rebroid. Set
# last so a new version reuses every earlier layer.
ARG REBROID_VERSION=dev
ENV REBROID_VERSION=$REBROID_VERSION

# Runs as root: the sockets of libvirt and QEMU are root's on most distributions.
ENTRYPOINT ["/sbin/tini", "--", "node", "dist/index.js"]
