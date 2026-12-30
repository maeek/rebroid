# libvirt hosts are first-class, reached by local socket or SSH

Status: accepted.
[ADR-0010](0010-host-agent.md) adds a third kind of host, reached through a Rebroid agent.
That is the recommended way to reach a remote host.
SSH as described here stays, but is not recommended.

Rebroid manages **Virtual machines** on several **Hosts** from the start.
A machine's identity is its host plus its libvirt UUID, and every contract, route and table carries the host.

There are two kinds of host:
- **The local host:** reached through the host's libvirt socket directory, bind-mounted into the orchestrator container.
  Mounting the directory, not the socket file, means the mount survives libvirtd recreating the socket on restart.
  The orchestrator starts as root, so libvirt lets it in without polkit.
- **Remote hosts over SSH** (not recommended since ADR-0010): reached over `qemu+ssh`, with a key pair Rebroid generates for each host.
  Each host's key fingerprint is pinned on first connect, and its private key is stored encrypted with the orchestrator's keyring.

libvirt's own TLS connections are not offered: SSH covers remote hosts, and certificates would add a second credential system.

Each host has one connection for events and separate groups of connections for calls, sorted by how long a call can take.
Volume uploads use connections of their own. libvirtd limits concurrent calls per client, which defaults to five, so events and quick reads must never wait behind slow lifecycle and guest-agent calls.
[CONTRIBUTING.md](../../CONTRIBUTING.md#virtual-machines) lists the groups.
(Amended 2026-12-22.)

Rebroid supports libvirt 8.0 and QEMU 6.2 or newer, the floor set by Ubuntu 22.04 LTS.
A host below that shows as unsupported and isn't used.

## Considered Options

- **One libvirt connection, with more hosts added later.** Less work now, but every ID, route and table would change later.
- **Remote hosts over TLS.** Needs a certificate authority and client certificates for every host, for no gain over SSH.
- **A Rebroid agent container on each remote host.** Could add out-of-band disk transfer and firewall control.
  Kept as a possible later addition, not needed to start.
  ADR-0010 adds it.

## Consequences

- Replaced by ADR-0010: a remote host's private key is sealed with the orchestrator keyring (ADR-0006).
  That protects it in a database copy or a passphrase-protected backup, but not against a compromised orchestrator.
  Rebroid suggests a restricted `authorized_keys` line so a leaked key only works from the Rebroid host.
  Losing the keyring means generating a new key for each remote host.
- A remote host gets no Rebroid firewall or egress control for its VMs.
- Console traffic for an SSH host uses Unix-socket channels on one SSH session per host, separate from the libvirt connections and opened on demand.
  Bulk disk traffic for a remote host goes through its SSH connection.
- Volume uploads go through libvirt on every kind of host, not through a mounted directory.
  The local host's console sockets are reached through a second, read-only mount of `/var/lib/libvirt/qemu`, where libvirt generates them.
- Rebroid runs on Linux hosts only.
  Development and verification need a Linux machine with KVM.
