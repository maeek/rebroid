#!/bin/sh
set -eu

create_secret() {
  node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
}

ensure_secret_file() {
  file_path="$1"
  mkdir -p "$(dirname "$file_path")"
  if [ ! -s "$file_path" ]; then
    # The other containers can read the file as soon as it appears.
    temporary_file="$(mktemp "${file_path}.XXXXXX")"
    trap 'rm -f "$temporary_file"' 0
    create_secret > "$temporary_file"
    if [ -n "${2:-}" ]; then
      chgrp "$2" "$temporary_file"
      chmod 640 "$temporary_file"
    fi
    mv -f "$temporary_file" "$file_path"
    trap - 0
  fi
}

# Refreshes a group-readable copy on every start, so an existing root-only
# secret is published and a regenerated one replaces a stale copy. Returns
# non-zero instead of exiting, for example on a read-only mount.
publish_group_readable_copy() {
  source_path="$1"
  copy_path="$2"
  temporary_file="$(mktemp "${copy_path}.XXXXXX" 2>/dev/null)" || return 1
  if cat "$source_path" > "$temporary_file" \
    && chgrp "$3" "$temporary_file" \
    && chmod 640 "$temporary_file" \
    && mv -f "$temporary_file" "$copy_path"; then
    return 0
  fi
  rm -f "$temporary_file"
  return 1
}

export BACKUPS_DIR="${BACKUPS_DIR:-/app/backups}"
# Compose mounts the broker's key volume here when external-adb is installed.
if [ -z "${EXTERNAL_ADB_KEYS_DIR:-}" ] && [ -d /app/external-adb-keys ]; then
  export EXTERNAL_ADB_KEYS_DIR=/app/external-adb-keys
fi

# Web and nginx run as an unprivileged user in the same container. Keep the
# orchestrator's state, uploads and keys root-only, also on volumes created by
# earlier versions.
if [ "$(id -u)" = "0" ]; then
  for state_dir in /app/data /app/uploads /app/workflow-secrets; do
    mkdir -p "$state_dir"
    chown root:root "$state_dir"
    chmod 700 "$state_dir"
  done
  # Backups hold secrets. An operator's bind mount keeps its owner.
  mkdir -p "$BACKUPS_DIR"
  chmod 700 "$BACKUPS_DIR"
fi

export DATABASE_PATH="${DATABASE_PATH:-/app/data/orchestrator.sqlite}"
export SETTINGS_PATH="${SETTINGS_PATH:-/app/data/orchestrator-settings.json}"
export UPLOADS_DIR="${UPLOADS_DIR:-/app/uploads}"
export RUNTIME_LOGS_DIR="${RUNTIME_LOGS_DIR:-/app/data/runtime-logs}"
export DOCKER_SOCKET_PATH="${DOCKER_SOCKET_PATH:-/var/run/docker.sock}"

if [ -z "${DOCKER_HOST:-}" ] && [ ! -S "$DOCKER_SOCKET_PATH" ]; then
  echo "No container engine socket at $DOCKER_SOCKET_PATH. Docker, Android and containers are unavailable; mount the socket there to use them." >&2
fi

# external-adb is optional: compose.yaml sets its URL only when it is installed.
# Web starts only after the orchestrator is healthy, so it finds this secret.
# Without the broker, remove the old copy so web stops accepting a secret no
# service holds.
broker_secret_file="${EXTERNAL_ADB_BROKER_SECRET_FILE:-/app/secrets/external-adb/broker-secret}"
if [ -n "${EXTERNAL_ADB_BROKER_URL:-}" ]; then
  # The broker mounts only this subdirectory and runs with GID 1000.
  ensure_secret_file "$broker_secret_file" 1000
  if [ -z "${EXTERNAL_ADB_BROKER_SECRET:-}" ]; then
    EXTERNAL_ADB_BROKER_SECRET="$(cat "$broker_secret_file")"
    export EXTERNAL_ADB_BROKER_SECRET
  fi
else
  rm -f "$broker_secret_file"
fi

if [ -z "${ORCHESTRATOR_SHARED_SECRET:-}" ]; then
  secret_file="${ORCHESTRATOR_SHARED_SECRET_FILE:-/app/secrets/rebroid-shared-secret}"
  ensure_secret_file "$secret_file"
  chmod 600 "$secret_file" 2>/dev/null || true
  # The display sidecar runs with GID 1000, cannot read the root-only file and
  # reads its copy from this fixed path wherever the source secret lives.
  display_secret_copy=/app/secrets/display-sidecar-secret
  if ! publish_group_readable_copy "$secret_file" "$display_secret_copy" 1000; then
    echo "Warning: could not publish the display sidecar secret to $display_secret_copy" >&2
  fi
  # The firewall agent mounts only this directory, so it cannot read the
  # broker or display secrets. It is optional: compose.yaml names its socket
  # only when it is installed.
  firewall_secret_dir="${FIREWALL_AGENT_SECRET_DIR:-/app/firewall-agent-secrets}"
  if [ -n "${FIREWALL_AGENT_SOCKET:-}" ] && [ -d "$firewall_secret_dir" ] \
    && ! publish_group_readable_copy "$secret_file" "$firewall_secret_dir/rebroid-shared-secret" 0; then
    echo "Could not publish the firewall agent secret to $firewall_secret_dir" >&2
    exit 1
  fi
  # The stream relay is optional too. It runs as user and group 10001 and
  # mounts only this directory.
  stream_relay_secret_dir="${STREAM_RELAY_SECRET_DIR:-/app/stream-relay-secrets}"
  if [ -n "${STREAM_RELAY_SOCKET:-}" ] && [ -d "$stream_relay_secret_dir" ] \
    && ! publish_group_readable_copy "$secret_file" "$stream_relay_secret_dir/rebroid-shared-secret" 10001; then
    echo "Could not publish the stream relay secret to $stream_relay_secret_dir" >&2
    exit 1
  fi
  export ORCHESTRATOR_SHARED_SECRET="$(cat "$secret_file")"
fi
export FIREWALL_AGENT_SHARED_SECRET="${FIREWALL_AGENT_SHARED_SECRET:-$ORCHESTRATOR_SHARED_SECRET}"

# A restore replaces the keyring at the default path, but never a file the
# operator named. Set always, so .env cannot change what the default is.
export WORKFLOW_INPUT_ENCRYPTION_KEYS_DEFAULT_FILE=/app/workflow-secrets/input-keys
export WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE="${WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE:-$WORKFLOW_INPUT_ENCRYPTION_KEYS_DEFAULT_FILE}"

exec "$@"
