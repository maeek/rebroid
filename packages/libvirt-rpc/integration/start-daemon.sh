#!/bin/sh
# Waits for the suite to copy the TLS certificates in, then runs libvirtd in
# the foreground so its log is the container's log.
set -eu
while [ ! -f /etc/pki/rpc-test/ready ]; do sleep 0.1; done
exec libvirtd --listen
