#!/bin/sh
set -eu

# Container workspaces are shown from a second origin: a port of its own, or the
# name in REBROID_STREAM_HOST on the main port. That name must never serve the
# console, so it cannot be one of the console's names.
stream_setting="$(printf '%s' "${REBROID_STREAM_HOST:-}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
stream_host="${stream_setting%:*}"
if [ -n "$stream_setting" ]; then
  if ! printf '%s\n' "$stream_setting" | grep -Eq '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[1-9][0-9]{0,4})?$'; then
    echo "REBROID_STREAM_HOST must be a host name or IPv4 address, with an optional port." >&2
    exit 1
  fi
  console_hosts="$(printf '%s' "${REBROID_TLS_HOSTS:-}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
  case ",$console_hosts,localhost,127.0.0.1,rebroid-web," in
    *",$stream_host,"*)
      echo "REBROID_STREAM_HOST must differ from localhost, 127.0.0.1 and the names in REBROID_TLS_HOSTS." >&2
      exit 1
      ;;
  esac
fi
case "${REBROID_STREAM_PORT:-3444}" in
  *[!0-9]*)
    echo "REBROID_STREAM_PORT must be a port number." >&2
    exit 1
    ;;
esac

# The names the certificate covers, as web normalized them, are the only Host
# values the console is served under. rebroid-web is the health check's name.
raw_hosts="${REBROID_TLS_HOSTS:-}"
if [ -s /app/web-data/certificates/hosts.txt ]; then
  raw_hosts="$(cat /app/web-data/certificates/hosts.txt)"
fi
server_names="$(printf '%s,localhost,127.0.0.1,rebroid-web' "$raw_hosts" | tr ',' '\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | awk -v stream_host="$stream_host" 'NF && tolower($0) != stream_host && !seen[$0]++' | tr '\n' ' ')"
server_names="${server_names% }"

case "$server_names" in
  *[!A-Za-z0-9._:\ -]*)
    echo "REBROID_TLS_HOSTS contains an invalid host." >&2
    exit 1
    ;;
esac

if ! trusted_proxies="$(printf '%s\n' "${REBROID_TRUSTED_PROXIES:-}" | tr ',' '\n' | awk '
  NF == 0 { next }
  NF != 1 { exit 1 }
  {
    parts = split($1, entry, "/")
    if (parts > 2 || (parts == 2 && entry[2] !~ /^[1-9][0-9]*$/)) exit 1
    if (entry[1] !~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ &&
        entry[1] !~ /^[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*$/) exit 1
    print "set_real_ip_from " $1 ";"
  }
')"; then
  echo "REBROID_TRUSTED_PROXIES must contain comma-separated IP addresses or CIDRs with nonzero prefixes." >&2
  exit 1
fi

# Optional services are resolved per request, so a removed service gives 502
# on its routes instead of stopping nginx. Docker's DNS is 127.0.0.11; Podman's
# is the network gateway. Zone-scoped IPv6 addresses cannot be used here.
if ! resolvers="$(awk '
  $1 != "nameserver" || $2 ~ /%/ { next }
  $2 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ { printf "%s ", $2; next }
  $2 ~ /^[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*$/ { printf "[%s] ", $2; next }
  { exit 1 }
' /etc/resolv.conf 2>/dev/null)"; then
  echo "/etc/resolv.conf contains an unsupported nameserver." >&2
  exit 1
fi
resolvers="${resolvers% }"

# compose.yaml names a reserved .internal alias, which upstream DNS cannot answer
# while the sidecar is removed. Older Compose files know only the service name.
display_host="${DISPLAY_SIDECAR_EDGE_HOST:-display-sidecar}"
case "$display_host" in
  *[!A-Za-z0-9.-]*)
    echo "DISPLAY_SIDECAR_EDGE_HOST contains an invalid host." >&2
    exit 1
    ;;
esac

# What the stream origin listens on, and the pages that may frame it: those
# under its own name on another port, or the console's names.
stream_listen_port=3444
stream_names="$server_names"
stream_ancestors='https://$host:*'
stream_parents=""
if [ -n "$stream_host" ]; then
  stream_listen_port=3443
  stream_names="$stream_host"
  stream_ancestors=""
  for name in $server_names; do
    case "$name" in
      rebroid-web | *:*) continue ;;
    esac
    stream_ancestors="$stream_ancestors https://$name:*"
    stream_parents="$stream_parents $name"
  done
  stream_ancestors="${stream_ancestors# }"
  stream_parents="${stream_parents# }"
fi
stream_client_files="$(sed 's/#.*//;s/[[:space:]]*$//;/^$/d;s/\./\\./g' /opt/rebroid-stream-client/client-files.txt | tr '\n' '|')"

# The access log follows REBROID_LOG_LEVEL when nginx starts: every request at debug, otherwise
# only server errors. nginx cannot change it without a restart, unlike the other services.
case "$(printf '%s' "${REBROID_LOG_LEVEL:-}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')" in
  debug) access_log_all=1 ;;
  *) access_log_all=0 ;;
esac

export REBROID_NGINX_SERVER_NAMES="$server_names"
export REBROID_NGINX_ACCESS_LOG_ALL="$access_log_all"
export REBROID_NGINX_TRUSTED_PROXIES="$trusted_proxies"
export REBROID_NGINX_RESOLVERS="${resolvers:-127.0.0.11}"
export REBROID_NGINX_DISPLAY_HOST="$display_host"
export REBROID_NGINX_STREAM_LISTEN_PORT="$stream_listen_port"
export REBROID_NGINX_STREAM_NAMES="$stream_names"
export REBROID_NGINX_STREAM_ANCESTORS="$stream_ancestors"
export REBROID_NGINX_STREAM_CLIENT_FILES="${stream_client_files%|}"
export REBROID_NGINX_STREAM_PARENTS="$stream_parents"
envsubst '${REBROID_NGINX_SERVER_NAMES} ${REBROID_NGINX_TRUSTED_PROXIES} ${REBROID_NGINX_RESOLVERS} ${REBROID_NGINX_DISPLAY_HOST} ${REBROID_NGINX_ACCESS_LOG_ALL} ${REBROID_NGINX_STREAM_LISTEN_PORT} ${REBROID_NGINX_STREAM_NAMES} ${REBROID_NGINX_STREAM_ANCESTORS} ${REBROID_NGINX_STREAM_CLIENT_FILES}' \
  < /opt/rebroid-edge/nginx.conf.template \
  > /tmp/rebroid-nginx.conf
mkdir -p /tmp/rebroid-stream
envsubst '${REBROID_NGINX_STREAM_PARENTS}' \
  < /opt/rebroid-stream-client/shell.html \
  > /tmp/rebroid-stream/shell.html

# -e keeps nginx from opening its built-in error log path.
exec nginx -e stderr -c /tmp/rebroid-nginx.conf -g 'daemon off;'
