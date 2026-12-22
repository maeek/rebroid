# Console XML fixtures

Hand-written, like `inventory/fixtures`: none was captured from a live libvirt host. They follow libvirt's schema (`domaincommon.rng` of libvirt 12.10) and its documentation. Replace them with `virsh dumpxml` captures (live, and with `--inactive`) when a Linux KVM host is available (ticket 14 of the console spec).

- `vnc-socket-live.xml`: a running machine set up for the console: VNC on a generated socket (path in the `socket` attribute and the `<listen>` element), `force-shared`, a USB tablet and a connected `qemu-vdagent` channel.
- `vnc-socket-inactive.xml`: the same machine's inactive definition, where the socket has no path yet.
- `vnc-socket-legacy-attribute.xml`: the socket given only as the graphics' `socket` attribute.
- `vnc-tcp.xml`: VNC on a TCP address.
- `vnc-tcp-password.xml`: VNC on a TCP address with a `passwd`.
- `vnc-not-shared.xml`: a socket without `force-shared`.
- `vnc-outside-mounts.xml`: a socket under `/run/user`.
- `vnc-password.xml`: a socket with a `passwd` (only the secure XML carries it).
- `vdagent-disconnected.xml`: a `qemu-vdagent` channel no guest process has open.
- `spicevmc.xml`: SPICE graphics with a `spicevmc` channel on `com.redhat.spice.0`.
- `no-vnc.xml`: SPICE graphics only.
