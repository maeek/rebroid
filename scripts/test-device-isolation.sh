#!/usr/bin/env bash
# Checks that one device cannot reach another through a container that joins
# every device network, as the orchestrator and the display sidecar do. Two
# privileged stand-ins for devices sit on two networks and route to each other
# through a third container that joins both. With the sysctl compose.yaml sets,
# nothing may arrive; a second round with forwarding on proves the test itself.
# Needs a Linux host with a rootful engine. Removes only what it creates.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
engine="${CONTAINER_ENGINE:-${CONTAINER_ENGINE_BIN:-${PODMAN_BIN:-docker}}}"
# The image the egress adapter is built from: it has ip and ping.
image="$(sed -n 's/^ARG ALPINE_IMAGE=//p' "${repo_root}/apps/egress-adapter/Dockerfile" | head -n 1)"
prefix="rebroid-isolation-test-$$"

cleanup() {
  for name in hub device-a device-b; do
    "${engine}" rm -f "${prefix}-${name}" >/dev/null 2>&1 || true
  done
  for name in a b; do
    "${engine}" network rm "${prefix}-${name}" >/dev/null 2>&1 || true
  done
}
trap cleanup EXIT

address_on() {
  "${engine}" inspect --format \
    "{{ (index .NetworkSettings.Networks \"${prefix}-$2\").IPAddress }}" "${prefix}-$1"
}

subnet_of() { "${engine}" exec "${prefix}-device-$1" ip -4 route show dev eth0 | sed -n '/scope link/s/ .*//p'; }

start_hub() {
  "${engine}" rm -f "${prefix}-hub" >/dev/null 2>&1 || true
  "${engine}" run -d --name "${prefix}-hub" --network "${prefix}-a" \
    --sysctl "net.ipv4.ip_forward=$1" "${image}" sleep 600 >/dev/null
  # The orchestrator joins the networks of devices while the container runs.
  "${engine}" network connect "${prefix}-b" "${prefix}-hub"
  "${engine}" exec "${prefix}-device-a" ip route replace "${subnet_b}" via "$(address_on hub a)"
  "${engine}" exec "${prefix}-device-b" ip route replace "${subnet_a}" via "$(address_on hub b)"
}

hub_setting() { "${engine}" exec "${prefix}-hub" cat "/proc/sys/net/$1" 2>/dev/null || echo absent; }

device_a_reaches() { "${engine}" exec "${prefix}-device-a" ping -c 3 -W 2 "$1" >/dev/null 2>&1; }

fail() {
  echo "FAILED: $1" >&2
  exit 1
}

for name in a b; do
  "${engine}" network create "${prefix}-${name}" >/dev/null
  "${engine}" run -d --name "${prefix}-device-${name}" --network "${prefix}-${name}" \
    --cap-add NET_ADMIN --cap-add NET_RAW "${image}" sleep 600 >/dev/null
done
subnet_a="$(subnet_of a)"
subnet_b="$(subnet_of b)"
device_b="$(address_on device-b b)"

start_hub 0
for interface in all default eth0 eth1; do
  [[ "$(hub_setting "ipv4/conf/${interface}/forwarding")" == 0 ]] || fail "IPv4 forwarding is on for ${interface}"
done
[[ "$(hub_setting ipv6/conf/all/forwarding)" =~ ^(0|absent)$ ]] || fail "IPv6 forwarding is on"
device_a_reaches "$(address_on hub a)" || fail "device A cannot reach the shared container, so the result would mean nothing"
if device_a_reaches "${device_b}"; then fail "device A reached device B through the shared container"; fi

start_hub 1
device_a_reaches "${device_b}" ||
  fail "device A cannot reach device B with forwarding on either: this host blocks the path itself, so the first result proves nothing"

echo "Devices cannot reach each other through a container on both networks."
