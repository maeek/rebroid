# syntax=docker/dockerfile:1

# One image for the orchestrator, web, edge proxy, firewall agent and stream
# relay. Each Compose service runs one role with its own user, capabilities and
# network:
#   rebroid-app orchestrator | web | edge | firewall-agent | stream-relay
# Build from the repository root: docker build -f deploy/app/Dockerfile .

ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS base
WORKDIR /workspace
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable

# What compiles native Node.js modules, for the orchestrator and web. The
# download is large, and one failed lookup fails apk, so it gets three tries.
# Another `apk add` installs only what is still missing.
FROM base AS build-tools
RUN for delay in 5 15 0; do \
    apk add --no-cache libc6-compat python3 make g++ && exit 0; \
    sleep "$delay"; \
  done; \
  exit 1

FROM build-tools AS orchestrator-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/orchestrator/package.json apps/orchestrator/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/display-sidecar-contracts/package.json packages/display-sidecar-contracts/package.json
COPY packages/agent-protocol/package.json packages/agent-protocol/package.json
COPY packages/engine-adapter/package.json packages/engine-adapter/package.json
COPY packages/libvirt-adapter/package.json packages/libvirt-adapter/package.json
COPY packages/libvirt-rpc/package.json packages/libvirt-rpc/package.json
COPY packages/rfb/package.json packages/rfb/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-orchestrator... --frozen-lockfile

FROM orchestrator-deps AS orchestrator-build
COPY packages/core /workspace/packages/core
COPY packages/display-sidecar-contracts /workspace/packages/display-sidecar-contracts
COPY packages/agent-protocol /workspace/packages/agent-protocol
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
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter rebroid-orchestrator deploy --prod /out
COPY apps/orchestrator /workspace/apps/orchestrator
WORKDIR /workspace/apps/orchestrator
RUN pnpm build

FROM build-tools AS web-deps
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/rfb/package.json packages/rfb/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-web... --frozen-lockfile

FROM web-deps AS web-build
WORKDIR /workspace/apps/web
# Workspace packages are symlinked; Next compiles @rebroid/core and @rebroid/rfb from source.
# The cache mount keeps Turbopack's build cache between builds.
COPY packages/core /workspace/packages/core
COPY packages/rfb /workspace/packages/rfb
COPY apps/web ./
RUN --mount=type=cache,target=/workspace/apps/web/.next/cache \
  pnpm build
# nginx serves these files and sends the compressed copy.
RUN find .next/static -type f \( -name '*.js' -o -name '*.css' -o -name '*.ttf' -o -name '*.svg' -o -name '*.wasm' \) \
  -exec gzip -9 -k {} +

FROM base AS firewall-agent-build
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

FROM base AS stream-relay-build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/stream-relay/package.json apps/stream-relay/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-stream-relay... --frozen-lockfile
COPY packages/core /workspace/packages/core
RUN pnpm --filter @rebroid/core build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter rebroid-stream-relay deploy --prod /out
COPY apps/stream-relay/tsconfig.json apps/stream-relay/tsconfig.build.json /workspace/apps/stream-relay/
COPY apps/stream-relay/src /workspace/apps/stream-relay/src
WORKDIR /workspace/apps/stream-relay
RUN pnpm build

# The web client of the Selkies release in the workspace images, which must be
# the same version (container-workspaces/catalog/workspace-images.ts). Only the
# listed files enter the image, with the licence (MPL-2.0).
FROM base AS selkies-client
# scripts/update-download.mjs changes the version and the checksum.
ARG SELKIES_VERSION=2.3.1
ARG SELKIES_SHA256=b253093c104fa392b4370ae271e067bb574dc3479a60d3c72ca86168b7f52edb
ADD --checksum=sha256:${SELKIES_SHA256} https://github.com/selkies-project/selkies/releases/download/${SELKIES_VERSION}/selkies-${SELKIES_VERSION}.tar.gz /selkies.tar.gz
COPY deploy/stream-client/client-files.txt deploy/stream-client/copy-client.sh ./
RUN sh copy-client.sh /selkies.tar.gz client-files.txt /client

# Encodes the screens of virtual machines as H.264, and their sound as Opus (packages/libvirt-adapter/screen-encoder).
# The same stage is in the Dockerfile of the host agent.
FROM ${NODE_IMAGE} AS screen-encoder
# scripts/update-download.mjs changes both.
ARG FFMPEG_VERSION=9.1
ARG FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
ADD --checksum=sha256:${FFMPEG_SHA256} https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder/build-ffmpeg.sh /build/
RUN sh /build/build-ffmpeg.sh /ffmpeg.tar.xz
COPY packages/libvirt-adapter/screen-encoder /build
RUN sh /build/build.sh /out

FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production
# What the encoders run with: x264, Opus, and the drivers of AMD and Intel GPUs, which
# are most of it. A layer of its own, so an update does not bring them again.
RUN apk add --no-cache intel-media-driver libva mesa-va-gallium opus x264-libs
# tini reaps processes. web: openssl makes the self-signed certificate and
# su-exec drops root. edge: nginx and envsubst. firewall-agent: iptables,
# nftables and iproute2 (egress policy routing), which do nothing without the
# NET_ADMIN capability only that service gets. Volume backup helpers run this
# image with GNU tar and zstd.
RUN apk add --no-cache \
  gettext-envsubst \
  ip6tables \
  iproute2 \
  iptables \
  libc6-compat \
  nftables \
  nginx \
  openssl \
  su-exec \
  tar \
  tini \
  zstd \
  && addgroup -S -g 10001 rebroid \
  && adduser -S -D -H -u 10001 -G rebroid rebroid

# Code lives under /opt; /app keeps the data, secret and upload mount points.
WORKDIR /opt/rebroid

COPY --from=orchestrator-build /out/node_modules ./orchestrator/node_modules
COPY --from=orchestrator-build /out/package.json ./orchestrator/package.json
COPY --from=orchestrator-build /workspace/apps/orchestrator/dist/src ./orchestrator/dist/src
COPY --chmod=755 apps/orchestrator/docker-entrypoint.sh ./orchestrator/docker-entrypoint.sh
# The orchestrator builds the Google Play patch worker image from these on first use.
COPY apps/gapps-patcher/Dockerfile apps/gapps-patcher/run.sh apps/gapps-patcher/android16.py /app/gapps-patcher/

COPY --from=web-build /workspace/apps/web/.next/standalone ./web/
COPY --from=web-build /workspace/apps/web/.next/static ./web/apps/web/.next/static
COPY --from=web-build /workspace/apps/web/public ./web/apps/web/public
COPY --chmod=755 apps/web/docker-entrypoint.sh ./web/docker-entrypoint.sh
# The offline restore runs web's restore CLI with plain Node, so it keeps the
# source layout its relative `.ts` imports need. Specs are left out.
COPY apps/web/src/server/persistence/schema.ts ./web-restore/src/server/persistence/schema.ts
COPY apps/web/src/server/persistence/migrations ./web-restore/src/server/persistence/migrations
COPY apps/web/src/server/persistence/restore ./web-restore/src/server/persistence/restore
RUN find ./web-restore -name '*.spec.ts' -delete \
  && printf '{ "type": "module" }\n' > ./web-restore/package.json

COPY --from=firewall-agent-build /out/node_modules ./firewall-agent/node_modules
COPY --from=firewall-agent-build /out/package.json ./firewall-agent/package.json
COPY --from=firewall-agent-build /workspace/apps/firewall-agent/dist ./firewall-agent/dist

COPY --from=stream-relay-build /out/node_modules ./stream-relay/node_modules
COPY --from=stream-relay-build /out/package.json ./stream-relay/package.json
COPY --from=stream-relay-build /workspace/apps/stream-relay/dist ./stream-relay/dist

COPY deploy/edge/nginx.conf.template deploy/edge/external-display.conf deploy/edge/host-agents.conf deploy/edge/proxy-headers.conf deploy/edge/stream-headers.conf deploy/edge/stream-proxy.conf deploy/edge/web-proxy.conf /opt/rebroid-edge/
COPY --chmod=755 deploy/edge/docker-entrypoint.sh /opt/rebroid-edge/docker-entrypoint.sh
# The page that shows container workspaces, and the client it loads.
COPY --from=selkies-client /client /opt/rebroid-stream-client/
COPY deploy/stream-client/client-files.txt deploy/stream-client/shell.html deploy/stream-client/shell.js deploy/stream-client/shell.css /opt/rebroid-stream-client/

COPY --from=screen-encoder /out/ /usr/local/bin/
COPY --chmod=755 deploy/app/rebroid-app.sh /usr/local/bin/rebroid-app
COPY deploy/app/supervisor.mjs deploy/app/log-lines.mjs ./

# The orchestrator runs as root and keeps its state root-only; web and nginx's
# workers run as the rebroid user, which owns only web's data and nginx's
# scratch space. The stream relay runs as the same user in its own container; a
# new volume at /run/rebroid-stream takes over the owner set here.
RUN mkdir -p \
  /app/backups \
  /app/data \
  /app/secrets \
  /app/uploads \
  /app/web-data \
  /app/workflow-secrets \
  /run/rebroid-firewall \
  /run/rebroid-stream \
  /opt/rebroid/web/apps/web/.next/cache \
  /tmp/nginx/client \
  /tmp/nginx/fastcgi \
  /tmp/nginx/proxy \
  /tmp/nginx/scgi \
  /tmp/nginx/uwsgi \
  && chmod 700 /app/backups /app/data /app/uploads /app/workflow-secrets \
  && chown rebroid:rebroid /app/web-data /run/rebroid-stream /opt/rebroid/web/apps/web/.next/cache \
  && chown -R rebroid:rebroid /tmp/nginx

# The release this image was built from, recorded in backups. Set last so a
# new version reuses every earlier layer.
ARG REBROID_VERSION=dev
ENV REBROID_VERSION=$REBROID_VERSION

EXPOSE 3102 3443
# Starts slowly on first run while the orchestrator prepares its state.
HEALTHCHECK --interval=15s --timeout=15s --start-period=3m --retries=5 CMD ["rebroid-app", "health"]
ENTRYPOINT ["/sbin/tini", "--", "rebroid-app"]
CMD ["all"]
