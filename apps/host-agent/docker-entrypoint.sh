#!/bin/sh
# Starts the host agent image: without a command the agent, and with
# `host-firewall` the firewall that runs beside it in a container of its own.
set -eu

case "${1:-agent}" in
  agent)
    exec node dist/index.js
    ;;
  host-firewall)
    # The agent puts the secret into the volume that the two share.
    export FIREWALL_BESIDE_HOST_AGENT=true FIREWALL_AGENT_SHARED_SECRET_FILE=/run/rebroid-firewall/secret
    exec node firewall/dist/index.js
    ;;
  *)
    echo "Usage: docker run <image> [agent|host-firewall]" >&2
    exit 64
    ;;
esac
