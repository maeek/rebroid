#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")"

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

export STREAM_RELAY_SOCKET="${STREAM_RELAY_SOCKET:-/tmp/rebroid-stream/relay.sock}"
export STREAM_RELAY_SHARED_SECRET="${STREAM_RELAY_SHARED_SECRET:-change-me}"

corepack pnpm build
exec corepack pnpm start
