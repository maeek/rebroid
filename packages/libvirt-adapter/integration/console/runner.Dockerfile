# The console harness's test runner (seam 2): the adapter's workspace with its
# dependencies, built like deploy/app/Dockerfile's orchestrator stages, plus the
# sources, so Vitest runs inside a container that shares the daemon
# container's network and its /var/run/libvirt and /var/lib/libvirt/qemu
# volumes (Unix sockets cannot cross the podman VM boundary through a bind mount).
# Build from the repository root:
#   docker build -f packages/libvirt-adapter/integration/console/runner.Dockerfile .

ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /workspace
RUN npm install --global corepack@0.37.0 && corepack enable
RUN apk add --no-cache --virtual .build-deps python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/agent-protocol/package.json packages/agent-protocol/package.json
COPY packages/libvirt-adapter/package.json packages/libvirt-adapter/package.json
COPY packages/libvirt-rpc/package.json packages/libvirt-rpc/package.json
COPY packages/rfb/package.json packages/rfb/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter @rebroid/libvirt-adapter... --frozen-lockfile

# As in the images.
FROM ${NODE_IMAGE} AS screen-encoder
# scripts/update-download.mjs changes both.
ARG FFMPEG_VERSION=9.1
ARG FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
ADD --checksum=sha256:${FFMPEG_SHA256} https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder/build-ffmpeg.sh /build/
RUN sh /build/build-ffmpeg.sh /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder /build
RUN sh /build/build.sh /out

FROM deps AS runner
RUN apk add --no-cache libva opus x264-libs
COPY --from=screen-encoder /out/ /usr/local/bin/
COPY packages/agent-protocol /workspace/packages/agent-protocol
COPY packages/libvirt-rpc /workspace/packages/libvirt-rpc
COPY packages/rfb /workspace/packages/rfb
RUN pnpm --filter @rebroid/agent-protocol build \
  && pnpm --filter @rebroid/libvirt-rpc build \
  && pnpm --filter @rebroid/rfb build
COPY packages/libvirt-adapter /workspace/packages/libvirt-adapter
WORKDIR /workspace/packages/libvirt-adapter
CMD ["pnpm", "test:console-integration"]
