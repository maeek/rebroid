#!/bin/sh
set -eu

# Runs in the app image's `all` role, next to the orchestrator: it starts as
# root to read the service secrets, then runs as the rebroid user, which owns
# only web's data.
web_user=rebroid
data_dir=/app/web-data

ensure_runtime_permissions() {
  if [ "$(id -u)" != "0" ]; then
    return
  fi

  mkdir -p "$data_dir"
  chown -R "$web_user:$web_user" "$data_dir" 2>/dev/null || true
}

run_as_web_user() {
  if [ "$(id -u)" = "0" ]; then
    exec su-exec "$web_user" "$@"
  fi

  exec "$@"
}

# The configured names first (the first is the certificate's common name),
# then localhost and 127.0.0.1, which a local reverse proxy can verify, and the
# name that shows container workspaces, without its port. The edge checks it.
normalize_tls_hosts() {
  stream_host="$(printf '%s' "${REBROID_STREAM_HOST:-}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
  printf '%s,localhost,127.0.0.1,%s' "${REBROID_TLS_HOSTS:-}" "${stream_host%:*}" \
    | tr ',' '\n' \
    | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' \
    | awk 'NF && !seen[$0]++'
}

ensure_tls_certificate() {
  cert_dir="${REBROID_TLS_CERT_DIR:-$data_dir/certificates}"
  cert_file="${REBROID_TLS_CERT_FILE:-$cert_dir/rebroid-web.crt}"
  key_file="${REBROID_TLS_KEY_FILE:-$cert_dir/rebroid-web.key}"
  hosts_file="$cert_dir/hosts.txt"
  config_file="$cert_dir/openssl.cnf"
  normalized_hosts="$(normalize_tls_hosts)"

  mkdir -p "$cert_dir"

  if [ -z "$normalized_hosts" ]; then
    normalized_hosts="localhost
127.0.0.1"
  fi

  should_generate=0
  if [ ! -s "$cert_file" ] || [ ! -s "$key_file" ] || [ ! -s "$hosts_file" ]; then
    should_generate=1
  elif [ "$(cat "$hosts_file")" != "$normalized_hosts" ]; then
    should_generate=1
  fi

  if [ "$should_generate" -eq 0 ]; then
    export REBROID_TLS_CERT_FILE="$cert_file"
    export REBROID_TLS_KEY_FILE="$key_file"
    return
  fi

  first_host="$(printf '%s\n' "$normalized_hosts" | head -n 1)"
  alt_names="$(printf '%s\n' "$normalized_hosts" | node -e '
const fs = require("node:fs");
const hosts = fs.readFileSync(0, "utf8").split(/\r?\n/).map(v => v.trim()).filter(Boolean);
let dns = 0;
let ip = 0;
for (const host of hosts) {
  if (/^[0-9a-f:.]+$/i.test(host)) {
    ip += 1;
    console.log(`IP.${ip} = ${host}`);
  } else {
    dns += 1;
    console.log(`DNS.${dns} = ${host}`);
  }
}
')"

  cat > "$config_file" <<EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = $first_host

[v3_req]
subjectAltName = @alt_names
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt_names]
$alt_names
EOF

  openssl req \
    -x509 \
    -nodes \
    -newkey rsa:2048 \
    -days "${REBROID_TLS_CERT_DAYS:-825}" \
    -keyout "$key_file" \
    -out "$cert_file" \
    -config "$config_file" >/dev/null 2>&1

  printf '%s' "$normalized_hosts" > "$hosts_file"
  chmod 600 "$key_file" 2>/dev/null || true
  chmod 644 "$cert_file" "$hosts_file" 2>/dev/null || true

  export REBROID_TLS_CERT_FILE="$cert_file"
  export REBROID_TLS_KEY_FILE="$key_file"
}

create_secret() {
  node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
}

ensure_secret_file() {
  file_path="$1"
  mkdir -p "$(dirname "$file_path")"

  if [ ! -s "$file_path" ]; then
    create_secret > "$file_path"
    chmod 600 "$file_path" 2>/dev/null || true
  fi
}

read_or_create_secret() {
  env_name="$1"
  file_path="$2"
  current_value="$(eval "printf '%s' \"\${$env_name:-}\"")"

  if [ -n "$current_value" ]; then
    return
  fi

  ensure_secret_file "$file_path"
  export "$env_name=$(cat "$file_path")"
}

read_shared_secret() {
  secret_file="$1"
  attempts=0
  while [ ! -s "$secret_file" ] && [ "$attempts" -lt 30 ]; do
    attempts=$((attempts + 1))
    sleep 1
  done

  if [ ! -s "$secret_file" ]; then
    echo "Shared secret file is unavailable at $secret_file." >&2
    exit 1
  fi

  cat "$secret_file"
}

export ORCHESTRATOR_API_URL="${ORCHESTRATOR_API_URL:-http://127.0.0.1:4100}"
export WEB_DATABASE_PATH="${WEB_DATABASE_PATH:-$data_dir/web.sqlite}"
export WEB_DEVICE_ICONS_PATH="${WEB_DEVICE_ICONS_PATH:-$data_dir/device-icons}"

ensure_runtime_permissions
ensure_tls_certificate
if [ -z "${ORCHESTRATOR_SHARED_SECRET:-}" ]; then
  ORCHESTRATOR_SHARED_SECRET="$(read_shared_secret "${ORCHESTRATOR_SHARED_SECRET_FILE:-/app/secrets/rebroid-shared-secret}")"
  export ORCHESTRATOR_SHARED_SECRET
fi
# The orchestrator writes the broker secret before the shared secret, and only
# when the optional external-adb service is installed.
broker_secret_file="${EXTERNAL_ADB_BROKER_SECRET_FILE:-/app/secrets/external-adb/broker-secret}"
if [ -z "${EXTERNAL_ADB_BROKER_SECRET:-}" ] && [ -s "$broker_secret_file" ]; then
  EXTERNAL_ADB_BROKER_SECRET="$(cat "$broker_secret_file")"
  export EXTERNAL_ADB_BROKER_SECRET
fi
read_or_create_secret NEXTAUTH_SECRET "${NEXTAUTH_SECRET_FILE:-$data_dir/nextauth-secret}"
read_or_create_secret MFA_ENCRYPTION_KEY "${MFA_ENCRYPTION_KEY_FILE:-$data_dir/mfa-encryption-key}"

if [ -z "${INITIAL_ADMIN_PASSWORD:-}" ] && [ ! -s "$WEB_DATABASE_PATH" ]; then
  initial_password_file="${INITIAL_ADMIN_PASSWORD_FILE:-$data_dir/initial-admin-password}"
  ensure_secret_file "$initial_password_file"
  export INITIAL_ADMIN_PASSWORD="$(cat "$initial_password_file")"
  # The web console deletes the file once admin sets a new password.
  export INITIAL_ADMIN_PASSWORD_FILE="$initial_password_file"
  echo "Initial Rebroid admin password written to $initial_password_file (mode 0600). It is deleted when admin sets a new password." >&2
fi

ensure_runtime_permissions
run_as_web_user "$@"
