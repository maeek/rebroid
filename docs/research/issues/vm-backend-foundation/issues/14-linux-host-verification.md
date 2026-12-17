# Linux host verification

Status: ready-for-human
Type: task
Blocked by: 06, and a Linux machine with KVM

Spec: ../spec.md (Testing Decisions: Linux host checklist; Further Notes).

No Linux KVM machine is available yet. When one is, run the test stack on it with the override from ticket 05, never on a host with an active deployment, and check:

- **Local host access.** The directory mount gives the root orchestrator access without polkit, on both a monolithic (Ubuntu 22.04 or 24.04) and a modular (Debian 13 or Fedora) libvirt.
- **Surviving restarts.** The mount and the connection survive `systemctl restart libvirtd` (or `virtqemud`).
- **Real guest lifecycle.** A small real guest is started, shut down gracefully, forced off, paused and resumed through the API, and events arrive.
- **Outside changes.** Changes made in virsh appear as outside changes in the activity log.
- **Second host.** A second Linux host added over SSH: the key pair and fingerprint pinning work, and so do inventory and lifecycle.
- **Serial console.** The serial console stream from the RPC package, against a real guest.

Record the results under `## Answer`.

Done when: The Answer records every item, including failures and the distro and libvirt versions used.
