# VMs are controlled over RDP or SPICE, with QEMU's VNC as the install and fallback console

People control a **Virtual machine** in the browser through a remote desktop protocol suited to its **Guest OS**: RDP when the guest runs an RDP server (Windows Pro, Enterprise, Education and Server editions, or xrdp or GNOME Remote Desktop on Linux), and SPICE when the guest runs the SPICE agent and the **Host**'s QEMU has SPICE. Each VM records which of the two it uses. QEMU's built-in VNC console is always there as well. It serves the operating system install, the boot and firmware screens, and any VM whose remote desktop doesn't work, and the console page offers it whenever the remote desktop fails to connect. VNC needs nothing in the guest, but it has no audio and no multiple monitors. Its clipboard needs a guest agent and libvirt 8.4 or newer on the host, and its traffic is lossless, so it is not the everyday control path.

All three protocols take the same route. The browser opens a WebSocket at the edge for a console session. The orchestrator mints a single-use session (the web app's BFF calls the orchestrator's mint) and binds it to the owner, the host, the libvirt UUID and the VM's current run. When the browser connects, the orchestrator asks the web app to authorize that browser for the session and rechecks the binding the way it does for the Docker terminal. The orchestrator then pipes the bytes to the target:
- **VNC:** QEMU's VNC Unix socket, rendered by noVNC. The orchestrator does the VNC handshake, so the browser never sees a VNC password, and it drops input and clipboard messages the session doesn't allow.
- **SPICE:** QEMU's SPICE Unix socket, with one WebSocket per SPICE channel, rendered by spice-html5.
- **RDP:** the guest's RDP port, reached by the orchestrator acting as the RDCleanPath gateway for IronRDP's WebAssembly client. The user types the guest credentials into that client, and Rebroid stores none.

No port is opened on the host or the LAN. On the local host, the orchestrator reaches QEMU's VNC sockets through a read-only mount of libvirt's QEMU state directory (`/var/lib/libvirt/qemu`), where libvirt generates them, beside the mounted run directory. On a host with an **Agent** (ADR-0010), the agent opens the socket next to QEMU, does the VNC security handshake there, and relays the bytes over its own connection for live streams. On an SSH host, which is not recommended, the orchestrator uses channels on one shared SSH connection: socket forwarding for VNC and SPICE, and TCP forwarding to the guest's address for RDP. SPICE and RDP may come to agent hosts only.

VNC stays lossless, because libvirt's graphics XML can't turn on QEMU's lossy mode. That is acceptable for install and fallback use.

## Considered Options

- **QEMU VNC as the only console.** It works for every VM without guest setup, but it lacks audio and multiple monitors, and it uses a lot of bandwidth over remote links.
- **SPICE everywhere.** RHEL 9 and 10 and their clones ship QEMU without SPICE, and spice-html5 sends lossless bitmaps with virtio-gpu.
- **Apache Guacamole for every protocol.** It is a new C service that decodes and re-encodes the screen for each viewer, and its SPICE support is unreleased. It remains the fallback for RDP if IronRDP's web client falls short in Firefox.
- **The display sidecar's WebRTC bridge.** It is built around H.264 that scrcpy has already encoded on the device, Android control messages and a published UDP port.
- **libvirt's RDP graphics (`qemu-rdp` on QEMU's D-Bus display).** It would give RDP without guest setup, but it is early and not packaged by supported distributions. Revisit it later.
- **KasmVNC.** It replaces a VNC server inside the guest, so it can't serve QEMU's console.
- **A new console sidecar.** It would duplicate the libvirt mount, the SSH keys and lifecycle tracking that the orchestrator already has.

## Consequences

- VNC ships first, with the phase 3 lifecycle, because installs and VMs created outside Rebroid need it. SPICE and RDP follow, and the console page treats them as the primary view once a VM has one.
- Rebroid makes sure each VM it manages has:
  - VNC on a Unix socket, without a password and shared, so viewers and automations don't disconnect each other;
  - a tablet input device for an absolute pointer;
  - a SPICE graphics device and agent channel when the VM uses SPICE.

  For VMs made outside Rebroid, these are offered as an edit that takes effect after a restart.
- RDP needs the guest's address: from the guest agent or DHCP leases, or entered by the user.
- **Local host:** Rebroid makes sure it can connect. libvirt's forwarding rules reject traffic from the orchestrator container to a guest on a NAT network. The firewall agent already runs in the host's network namespace, so it opens the path for the guest's RDP port: for the orchestrator only, and only while an RDP session needs it.
  - Two mechanisms are candidates: a narrow allow rule, or relaying the connection from the host's namespace, where libvirt permits host-to-guest traffic.
  - The mechanism must work with both of libvirt's firewall backends (iptables and nftables) and survive libvirt reapplying its rules when a network restarts. The console spec picks it after testing both.
- **Remote hosts:** Rebroid changes no firewall. The host's agent or sshd connects to the guest from the host itself. If the host's own firewall or network layout blocks that, the operator configures the host, and the operator docs say what has to be reachable.
- SSH hosts need forwarding allowed for Rebroid's SSH key: the suggested `authorized_keys` line keeps `restrict` and the forced `virt-ssh-helper` and adds `port-forwarding` (ADR-0005, ADR-0006). OpenSSH can't keep TCP closed while allowing Unix-socket channels. In `authorized_keys`, `permitopen` rejects `none` and any entry also restricts Unix-socket channels. In `sshd_config` (checked on OpenSSH 10.0), `AllowTcpForwarding no` or `remote` and any `PermitOpen` entry refuse them too, and `AllowTcpForwarding local` allows local TCP and Unix-socket forwarding together. Rebroid therefore also suggests, as optional hardening, an `sshd_config` `Match` block for the SSH user that closes the rest: `AllowTcpForwarding local`, `AllowStreamLocalForwarding local`, `PermitListen none`, no X11 and no tty. It doesn't close local TCP forwarding: a leaked key can still open local TCP connections from the host, which it can already do as root through libvirt. Closing that needs the host's own firewall, outside OpenSSH. RDP will need TCP to guest addresses and revisits both.
- On SSH hosts, the console socket path comes from the machine's live XML on that host and is used as is: the SSH user's permissions are the boundary, not a directory list in Rebroid. An agent opens only sockets in the directories it was given, as the orchestrator does on the local host.
- The orchestrator carries console traffic, so its CPU and network use grows with the number of open consoles. The pipes themselves are cheap.
- **Automations drive the VNC console.** It sees the physical screen before and without any login, needs no credentials, and doesn't take over the user's RDP session. The orchestrator opens its own shared VNC connection for screenshots, keys and an absolute pointer, at a fixed resolution. Automations still get the clipboard and arbitrary text:
  - **Clipboard read and write** uses VNC's extended clipboard, through QEMU's clipboard agent channel and the guest's SPICE agent.
    - A VM that uses SPICE has its agent channel taken by SPICE, so automations reach the clipboard through a minimal SPICE agent connection instead.
    - Either way, the clipboard needs the agent in the guest, and the automation target reports clipboard as a capability only when the agent is connected.
  - **Text, including special characters:**
    1. Keys from a keyboard layout table for the guest's layout (a VM setting, US by default), including Shift, AltGr and dead keys.
    2. A clipboard paste for characters the layout can't produce.
    3. If neither works, the step fails with a clear error rather than typing something else.
- If VNC can't deliver one of these, an automation transport over SPICE or RDP is added later. RDP can type Unicode directly. Automations never lose a function because people use another protocol.
