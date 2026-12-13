#!/bin/sh
# Starts the Rebroid app image: `all` runs the orchestrator, web console and
# edge together (the default); `firewall-agent` runs the optional firewall.
# The single roles are what `all` starts. `restore` restores a backup while
# web and the orchestrator are stopped; `all` also runs it for a restore
# scheduled from the console.
set -eu

usage() {
  echo "Usage: rebroid-app all|firewall-agent|orchestrator|web|edge" >&2
  echo "       rebroid-app restore --file <backup> [--passphrase-file <file>] [--discard-current-device-data] [--force]" >&2
  echo "       rebroid-app restore --pending" >&2
  echo "       rebroid-app health [all|firewall-agent|orchestrator|web|edge]" >&2
}

# The image's HEALTHCHECK runs `rebroid-app health`, which probes what this
# container started: `all` unless it records another role.
role_file=/tmp/rebroid-role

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
    firewall-agent)
      exec node -e "require('node:http').get({ socketPath: process.env.FIREWALL_AGENT_SOCKET || '/run/rebroid-firewall/agent.sock', path: '/v1/health', timeout: 2500 }, r => process.exit(r.statusCode < 400 ? 0 : 1)).on('error', () => process.exit(1)).on('timeout', () => process.exit(1))"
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
  firewall-agent)
    printf '%s\n' "$role" > "$role_file" || echo "Could not record the role for health checks." >&2
    cd /opt/rebroid/firewall-agent
    exec node dist/index.js "$@"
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
    export NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT="${PORT:-3101}" AUTH_TRUST_HOST="${AUTH_TRUST_HOST:-true}"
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
