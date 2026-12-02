#!/bin/sh
set -eu

raw_hosts="${REBROID_PUBLIC_HOSTS:-${REBROID_TLS_HOSTS:-}}"
if [ -z "$raw_hosts" ] && [ -s /app/data/certificates/hosts.txt ]; then
  raw_hosts="$(cat /app/data/certificates/hosts.txt)"
fi
server_names="$(printf '%s' "${raw_hosts:-localhost,127.0.0.1}" | tr ',' '\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | awk 'NF' | tr '\n' ' ') rebroid-web"

case "$server_names" in
  *[!A-Za-z0-9._:\ -]*)
    echo "REBROID_PUBLIC_HOSTS/REBROID_TLS_HOSTS contains an invalid host." >&2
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

export REBROID_NGINX_SERVER_NAMES="$server_names"
export REBROID_NGINX_TRUSTED_PROXIES="$trusted_proxies"
envsubst '${REBROID_NGINX_SERVER_NAMES} ${REBROID_NGINX_TRUSTED_PROXIES}' \
  < /opt/rebroid-edge/nginx.conf.template \
  > /tmp/rebroid-nginx.conf

exec nginx -c /tmp/rebroid-nginx.conf -g 'daemon off;'
