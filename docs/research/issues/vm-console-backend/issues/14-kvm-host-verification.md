# KVM host verification for consoles

Status: ready-for-human
Type: task
Blocked by: 04, 05, 09, 13, and a Linux machine with KVM

Spec: ../spec.md (Testing Decisions: KVM host checklist; Further Notes: ADR corrections).

No Linux KVM machine is available yet. When one is, run the test stack with the libvirt override, never on a host with an active deployment. Check on Ubuntu 22.04 or 24.04 (AppArmor) and on Fedora or Debian with SELinux where available:

- **Socket path.** A VM after console setup gets `/var/lib/libvirt/qemu/domain-<id>-<name>/vnc.sock` (or wherever libvirt generates it), and the live XML reports it.
- **Local access.** The orchestrator, as root in its container, connects through the read-only `/var/lib/libvirt/qemu` mount, with AppArmor and with SELinux. Record any mount label (`:z`) or `security_opt` that SELinux needs.
- **SSH user.** A non-root SSH user in the QEMU user's group (`kvm` or `qemu`) can connect to the socket through `direct-streamlocal`; root can.
- **OpenSSH.** The suggested `authorized_keys` line and the `Match` block behave as in the harness, on the distro's own OpenSSH.
- **Clipboard.** End to end with `qemu-vdagent` (libvirt 8.4+) and `spice-vdagent` on a GNOME guest, and on Windows with virtio-win's agent if possible. The live XML's channel `state` follows the agent connecting and disconnecting. On a libvirt 8.0 host, the clipboard reports `host-too-old`.
- **Resize.** `SetDesktopSize` with virtio-gpu on Linux and with the virtio-win display driver on Windows; what happens with BIOS VGA and QXL.
- **virt-manager.** It still opens the console of a VM after Rebroid's setup, locally and over `qemu+ssh`.
- **Real numbers.** Bandwidth and orchestrator CPU for one and for four viewers on a desktop guest, on a LAN.
- **Automation lease.** On a real Linux desktop guest: a screenshot, typed text with `de` and `fr` layouts including dead keys, and a clipboard paste.
- **Anything ticket 04 moved here** because libvirtd couldn't run under podman.

Record the results, distros and versions under `## Answer`, and say which ADR amendments in the spec's Further Notes they confirm.

Done when: the Answer records every item, including failures.
