#!/bin/sh
# Starts the Rebroid app image: `all` runs the orchestrator, web console and
# edge together (the default); `firewall-agent` runs the optional firewall and
# `stream-relay` the optional relay to virtual machines and workspaces.
# `host-firewall` runs the firewall beside the host agent of another server. The
# single roles are what `all` starts. `restore` restores a backup while web and
# the orchestrator are stopped; `all` also runs it for a restore scheduled from
# the console.
set -eu

usage() {
  echo "Usage: rebroid-app all|firewall-agent|host-firewall|stream-relay|orchestrator|web|edge" >&2
  echo "       rebroid-app restore --file <backup> [--passphrase-file <file>] [--discard-current-device-data] [--force]" >&2
  echo "       rebroid-app restore --pending" >&2
  echo "       rebroid-app health [all|firewall-agent|host-firewall|stream-relay|orchestrator|web|edge]" >&2
}

# The image's HEALTHCHECK runs `rebroid-app health`, which probes what this
# container started: `all` unless it records another role.
role_file=/tmp/rebroid-role

# Probes a role that listens on a Unix socket.
socket_health() {
  exec node -e "require('node:http').get({ socketPath: process.argv[1], path: '/v1/health', timeout: 2500 }, r => process.exit(r.statusCode < 400 ? 0 : 1)).on('error', () => process.exit(1)).on('timeout', () => process.exit(1))" "$1"
}

# Exits 0 when the role answers its liveness probe.
health() {
  checked_role="${1:-}"
  if [ -z "$checked_role" ] && [ -r "$role_file" ]; then
    checked_role="$(cat "$role_file")"
  fi
  case "${checked_role:-all}" in
    all)
      rebroid-app health orchestrator && rebroid-app health web && exec rebroid-app health edge
      ;;
    orchestrator)
      exec node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4100) + '/health/live', { signal: AbortSignal.timeout(4000) }).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
      ;;
    web)
      exec node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3101) + '/api/health', { redirect: 'manual', signal: AbortSignal.timeout(4000) }).then(r => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))"
      ;;
    edge)
      exec wget --no-check-certificate --header='Host: rebroid-web' -qO /dev/null https://127.0.0.1:3443/edge-health
      ;;
    firewall-agent | host-firewall)
      socket_health "${FIREWALL_AGENT_SOCKET:-/run/rebroid-firewall/agent.sock}"
      ;;
    stream-relay)
      socket_health "${STREAM_RELAY_SOCKET:-/run/rebroid-stream/relay.sock}"
      ;;
    *)
      usage
      exit 64
      ;;
  esac
}

role="${1:-}"
[ "$#" -eq 0 ] || shift

case "$role" in
  all)
    exec node /opt/rebroid/supervisor.mjs
    ;;
  firewall-agent | stream-relay)
    printf '%s\n' "$role" > "$role_file" || echo "Could not record the role for health checks." >&2
    cd "/opt/rebroid/$role"
    exec node dist/index.js "$@"
    ;;
  host-firewall)
    # The host agent puts the secret into the volume that the two share.
    export FIREWALL_BESIDE_HOST_AGENT=true FIREWALL_AGENT_SHARED_SECRET_FILE=/run/rebroid-firewall/secret
    exec rebroid-app firewall-agent "$@"
    ;;
  orchestrator)
    cd /opt/rebroid/orchestrator
    exec ./docker-entrypoint.sh node dist/src/main.js "$@"
    ;;
  web)
    cd /opt/rebroid/web
    # Set here, not in the image: the orchestrator also reads PORT, and the
    # engine sets HOSTNAME to the container ID. HOSTNAME is the bind address:
    # loopback, so only nginx and the orchestrator in this container reach web.
    export NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT="${PORT:-3101}"
    exec ./docker-entrypoint.sh node apps/web/server.js "$@"
    ;;
  edge)
    exec /opt/rebroid-edge/docker-entrypoint.sh "$@"
    ;;
  restore)
    # The orchestrator's environment: the same paths, keys and engine socket.
    cd /opt/rebroid/orchestrator
    exec ./docker-entrypoint.sh node dist/src/backups/restore/restore-main.js "$@"
    ;;
  health)
    health "$@"
    ;;
  help | -h | --help)
    usage
    ;;
  *)
    usage
    exit 64
    ;;
esac
