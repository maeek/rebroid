# The console harness's test runner (seam 2): the orchestrator's workspace with
# its dependencies, built like deploy/app/Dockerfile's orchestrator stages, plus
# the sources, so jest runs inside a container that shares the daemon
# container's network and its /var/run/libvirt and /var/lib/libvirt/qemu
# volumes (Unix sockets cannot cross the podman VM boundary through a bind mount).
# Build from the repository root:
#   docker build -f apps/orchestrator/integration/console/runner.Dockerfile .

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS deps
WORKDIR /workspace
RUN npm install --global corepack@0.37.0 && corepack enable
RUN apk add --no-cache --virtual .build-deps python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/orchestrator/package.json apps/orchestrator/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/display-sidecar-contracts/package.json packages/display-sidecar-contracts/package.json
COPY packages/libvirt-rpc/package.json packages/libvirt-rpc/package.json
COPY packages/rfb/package.json packages/rfb/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter rebroid-orchestrator... --frozen-lockfile

FROM deps AS runner
COPY packages/core /workspace/packages/core
COPY packages/display-sidecar-contracts /workspace/packages/display-sidecar-contracts
COPY packages/libvirt-rpc /workspace/packages/libvirt-rpc
COPY packages/rfb /workspace/packages/rfb
RUN pnpm --filter @rebroid/core build \
  && pnpm --filter @rebroid/libvirt-rpc build \
  && pnpm --filter @rebroid/rfb build
COPY apps/orchestrator /workspace/apps/orchestrator
WORKDIR /workspace/apps/orchestrator
CMD ["pnpm", "test:console-integration"]
