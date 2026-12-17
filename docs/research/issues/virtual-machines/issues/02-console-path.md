# Research: VM console in the browser

Status: resolved
Type: research
Blocked by: none

Spec: ../spec.md (phase 3; phase 4 step 1; Open questions). Decisions: ADR-0005.

Pick a baseline console that works for every VM with no setup in the guest, then rank the richer options to add later. Each option must be reachable without opening ports on the host or the LAN:
- **Local host:** QEMU listens on a Unix socket inside the libvirt run directory that is already mounted into the orchestrator.
- **SSH hosts:** a channel tunnelled through the host's existing SSH connection.

Options to compare:

| Option | Notes |
|---|---|
| QEMU's built-in VNC through a WebSocket proxy at the edge, with noVNC in the browser | Expected baseline, because every QEMU VM can have it |
| SPICE through spice-html5 or a newer web client | Compare against the baseline |
| Apache Guacamole (`guacd`) | One gateway for VNC and RDP. RDP needs setup in the guest (Windows, or xrdp on Linux) |
| The display sidecar's WebRTC bridge fed by a VM framebuffer | Only if it can work without scrcpy and Android assumptions |

KasmVNC is out: it replaces the VNC server inside a desktop, so it can't serve QEMU's console.

For each option, report:
- latency and CPU on the host;
- keyboard layouts, clipboard, audio, resizing and multiple monitors;
- licence;
- how much code and how many new services it needs;
- whether the stream can be bound to a verified viewer grant, as device viewer media is;
- whether automations can use the same session to take screenshots and send input at a fixed resolution (parent phase 4).

Done when the baseline, the order of follow-up protocols and the reasons for both are written under `## Answer`.

## Answer

Full findings, measurements and drafts: [vm-console.md](../../../vm-console.md).

**Decided in [ADR-0007](../../../../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md):**
- People control VMs over RDP or SPICE, chosen per VM.
- QEMU VNC, kept lossless, is the always-available console for the OS install, boot screens and fallback when the remote desktop fails.
- On the local host, the firewall agent opens the guest's RDP port for the orchestrator. On remote hosts, the operator makes the guest reachable from the host.
- Automations drive VNC. They keep the clipboard (through the guest's agent) and arbitrary text (keys from a per-VM layout table, or a clipboard paste).

The spike's findings follow; "baseline" below means that always-available VNC console.

**Baseline: QEMU VNC on a Unix socket, piped over a WebSocket by the orchestrator, with noVNC in the browser.**
- Every QEMU VM has it without guest setup, no port is opened, and both licences fit (noVNC MPL-2.0).
- No new service. The orchestrator already holds the libvirt directory, the SSH connections and the lifecycle events.
- A new edge route admits the WebSocket after web authorizes a console session bound to owner, host, UUID and domain run, rechecked like the Docker terminal.
- The pipe does the RFB handshake and drops input and clipboard messages the grant doesn't allow.
- Remote hosts use ssh2 streamlocal channels on a shared per-host SSH connection.
- Automations open their own shared RFB connection to the same server: screenshots, scancode keys, absolute pointer, and a fixed resolution with `SetDesktopSize`, with a scaling fallback.
- The prototype verified all of this under TCG, locally and through SSH, alongside a noVNC viewer.

**Follow-ups, in order:**
1. SPICE through vendored spice-html5: audio, UTF-8 clipboard and file upload. Same pipe and grant. Not on RHEL 9/10 hosts.
2. RDP to the guest's own server through IronRDP's WASM client, with the orchestrator as its RDCleanPath gateway. This is the high-quality path for Windows Pro and Server, xrdp and GNOME Remote Desktop.
3. libvirt RDP graphics with `qemu-rdp`: watch only, too immature to plan.

**Rejected:**
- Guacamole: a new C service that re-encodes per viewer, with SPICE unreleased.
- The WebRTC bridge: built around pre-encoded H.264 from scrcpy and a published UDP port.
- KasmVNC.

**Before the console spec**, verify on a KVM host:
- where libvirt puts the socket relative to the mounted directory, and AppArmor and SELinux;
- the remote SSH user's access to it;
- the `authorized_keys` change from `restrict` to `restrict,port-forwarding,permitopen="none"`;
- clipboard through `qemu-vdagent`;
- Windows resize.

None of these change the choice.
