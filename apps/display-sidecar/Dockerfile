# syntax=docker/dockerfile:1

# The scrcpy release supplies the Android server and adb. The sidecar passes
# this version to the server, which refuses any other. Update both values with
# scripts/scrcpy-release.mjs.
ARG SCRCPY_VERSION=5.2
ARG SCRCPY_SHA256=b5a13b73dd82d39dd2816b68e28c2f1ef8944d116b29b21b7f0ffd4cda174a9d

ARG NODE_DEBIAN_IMAGE=node:26-bookworm-slim
ARG GO_IMAGE=golang:1-bookworm
ARG JDK_IMAGE=eclipse-temurin:25-jdk-jammy

FROM ${NODE_DEBIAN_IMAGE} AS builder

WORKDIR /workspace
# Node.js 25 and later no longer bundle Corepack.
RUN npm install --global corepack@0.37.0 && corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/display-sidecar/package.json apps/display-sidecar/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --filter @rebroid/display-sidecar... --frozen-lockfile
COPY packages/core /workspace/packages/core
RUN pnpm --filter @rebroid/core build
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm --filter @rebroid/display-sidecar deploy --prod /out

WORKDIR /workspace/apps/display-sidecar
COPY apps/display-sidecar/tsconfig.json apps/display-sidecar/tsconfig.build.json ./
COPY apps/display-sidecar/scripts ./scripts
COPY apps/display-sidecar/src ./src
RUN pnpm build

FROM ${GO_IMAGE} AS webrtc-bridge

RUN apt-get update \
  && apt-get install -y --no-install-recommends libopus-dev \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY apps/display-sidecar/webrtc-bridge/go.mod apps/display-sidecar/webrtc-bridge/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY apps/display-sidecar/webrtc-bridge ./
RUN --mount=type=cache,target=/go/pkg/mod \
  --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/rebroid-webrtc-bridge .
# The audio encoder links libopus statically, so the runtime image needs no
# codec packages. An encoder built without libopus fails on empty input.
RUN --mount=type=cache,target=/go/pkg/mod \
  --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=1 go build -trimpath -tags 'opus opus_static' -ldflags='-s -w' \
    -o /out/rebroid-opus-encoder ./cmd/opus-encoder \
  && /out/rebroid-opus-encoder < /dev/null

FROM ${JDK_IMAGE} AS android-input

ENV ANDROID_HOME=/opt/android-sdk
# The platform must be Android 15 (API 35), which the paths below and build.sh name.
ARG ANDROID_PLATFORM_VERSION=35_r02
ARG ANDROID_PLATFORM_SHA256=0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0
ARG ANDROID_BUILD_TOOLS_VERSION=35
ARG ANDROID_BUILD_TOOLS_SHA256=bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88
ADD --checksum=sha256:${ANDROID_PLATFORM_SHA256} https://dl.google.com/android/repository/platform-${ANDROID_PLATFORM_VERSION}.zip /tmp/platform.zip
ADD --checksum=sha256:${ANDROID_BUILD_TOOLS_SHA256} https://dl.google.com/android/repository/build-tools_r${ANDROID_BUILD_TOOLS_VERSION}_linux.zip /tmp/build-tools.zip
WORKDIR /opt/android-sdk/platforms
RUN jar xf /tmp/platform.zip android-35/android.jar android-35/uiautomator.jar android-35/optional/android.test.base.jar
WORKDIR /opt/android-sdk/build-tools
RUN jar xf /tmp/build-tools.zip android-15/lib/d8.jar && mv android-15 35.0.0
WORKDIR /src/android-input
COPY apps/display-sidecar/android-input/FocusedTextInput.java apps/display-sidecar/android-input/build.sh ./
RUN sh build.sh

FROM ${NODE_DEBIAN_IMAGE} AS scrcpy-server

ARG SCRCPY_VERSION
ARG SCRCPY_SHA256
ADD --checksum=sha256:${SCRCPY_SHA256} \
  https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-linux-x86_64-v${SCRCPY_VERSION}.tar.gz /tmp/scrcpy.tar.gz
RUN mkdir -p /tmp/scrcpy \
  && tar -xzf /tmp/scrcpy.tar.gz -C /tmp/scrcpy --strip-components=1 \
  && test -f /tmp/scrcpy/scrcpy-server

FROM ${NODE_DEBIAN_IMAGE} AS runtime

ARG SCRCPY_VERSION

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
  ca-certificates \
  libusb-1.0-0 \
  && install -d -m 0700 -o 1000 -g 1000 /app/adb-keys \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
  PORT=8000 \
  SCRCPY_VERSION=${SCRCPY_VERSION} \
  SCRCPY_SERVER_PATH=/opt/rebroid-display-sidecar/scrcpy-server \
  DISPLAY_WEBRTC_BRIDGE_PATH=/opt/rebroid-display-sidecar/rebroid-webrtc-bridge \
  DISPLAY_AUDIO_ENCODER_PATH=/opt/rebroid-display-sidecar/rebroid-opus-encoder \
  DISPLAY_WEBRTC_UDP_PORT=40000

WORKDIR /opt/rebroid-display-sidecar

COPY --from=builder /workspace/apps/display-sidecar/dist ./dist
COPY --from=builder /out/node_modules ./node_modules
COPY --from=builder /out/package.json ./package.json
COPY --from=android-input /src/dist/android-input/focused-text-input.jar ./dist/android-input/focused-text-input.jar
COPY --from=scrcpy-server /tmp/scrcpy/adb ./platform-tools/adb
# Managed ADB commands run in a Debian login shell, which resets PATH.
RUN ln -s "$PWD/platform-tools/adb" /usr/local/bin/adb \
  && adb version \
  && sh -lc 'timeout 5s adb version'
COPY --from=scrcpy-server /tmp/scrcpy/scrcpy-server ./scrcpy-server
COPY --from=webrtc-bridge /out/rebroid-webrtc-bridge ./rebroid-webrtc-bridge
COPY --from=webrtc-bridge /out/rebroid-opus-encoder ./rebroid-opus-encoder

USER node
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health/ready', { signal: AbortSignal.timeout(3000) }).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "dist/main.js"]
