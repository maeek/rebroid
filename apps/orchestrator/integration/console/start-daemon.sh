#!/bin/sh
# Starts sshd, then runs libvirtd in the foreground so its log is the
# container's log. The runner connects to /var/run/libvirt/libvirt-sock.
set -eu
mkdir -p /run/sshd /etc/rebroid-console
ssh-keygen -A >/dev/null
# The harness script hands the runner's public key in; tests that need other
# keys write the file themselves.
printf '%s\n' "${CONSOLE_SSH_AUTHORIZED_KEY:-}" > /etc/rebroid-console/authorized_keys
chmod 600 /etc/rebroid-console/authorized_keys
/usr/sbin/sshd
exec libvirtd
