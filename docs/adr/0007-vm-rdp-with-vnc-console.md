# VMs are controlled over RDP, with QEMU's VNC as the console and recovery path

Status: accepted. The VNC console is built. RDP is planned and starts with a prototype. (Amended 2026-12-22: SPICE used to be a second everyday protocol, and Rebroid stored no guest credentials.)

People control a **Virtual machine** in the browser in two ways:

- **VNC, the console.** QEMU's built-in VNC server shows the machine's own screen. It needs nothing in the guest, so it serves the operating system install, the firmware and boot screens, and repair when the guest has no network. Any QEMU machine can have it. It has no sound in the browser, shows one screen and is lossless, because libvirt's XML can't turn on QEMU's lossy mode. That is too slow for everyday work over the internet.
- **RDP, the better path (planned).** The guest's own RDP server sends compressed video and sound, played by IronRDP's WebAssembly client. Windows Pro, Enterprise, Education and Server have one built in. A Linux guest needs GNOME Remote Desktop or xrdp. When RDP is not available or fails, the page offers the console.

Rebroid installs nothing in a guest. It can configure an RDP server that is already there. Windows Home can't host RDP and keeps the console.

## The route

The browser opens a WebSocket at the edge for a **Console session**. The session is single use and bound to the user, the host, the libvirt UUID and the VM's current run. The orchestrator asks the web app to authorize the browser before it accepts the WebSocket, checks access again while the console is open, and passes the bytes to the target. RDP will use the same sessions.

- **VNC** goes to QEMU's Unix socket and is rendered by noVNC. Rebroid does the VNC sign-in itself, so the browser never sees a VNC password, and it drops input and clipboard messages the session doesn't allow.
- **RDP** goes to the guest's RDP port. The orchestrator opens TLS to the guest, hands the certificate to IronRDP (the RDCleanPath message) and then copies bytes. The first version has no view-only mode, because that would mean reading RDP input in the orchestrator.

No port is opened on the host or the LAN. How the target is reached depends on the **Host**:

| Host | VNC | RDP (planned) |
| --- | --- | --- |
| Local | A read-only mount of `/var/lib/libvirt/qemu`, where libvirt creates the sockets | Relayed from the host's network namespace |
| With an **Agent** (ADR-0010) | The agent opens the socket, signs in and relays the bytes | The agent finds the guest's address and connects to it, also from the host's network namespace |
| Over SSH, not recommended | A Unix-socket channel on one shared SSH connection | May not be offered |

**Why RDP is relayed.** libvirt's forwarding rules reject traffic from the orchestrator's container to a guest on a NAT network. With libvirt's nftables backend, an allow rule in another table can't override that reject, and a rule inside libvirt's own table is lost when libvirt writes its rules again. libvirt permits traffic from the host itself, so a process in the host's network namespace makes the connection. The RDP prototype has to prove this. Which process does it is open: on the local host the firewall agent already runs in that namespace, while the agent's container has a network of its own today.

## Guest credentials

Rebroid never creates an account in a guest. People sign in with an account that already exists there. (Changed on 2026-12-23. Before, Rebroid was to create a separate guest account for RDP.)

At first the user types the user name and password for each connection, and they stay in the page. Saving them is planned. Saved credentials are sealed with the orchestrator keyring (ADR-0006), so neither the database nor a backup with a passphrase shows them. The orchestrator opens them for a connection. The web process can't, because it never holds the keyring: it only passes them to the browser of someone who may open that machine over RDP.

IronRDP signs in from the browser, so a saved password still reaches that browser. Saving therefore protects the disk, not the password from the people who may use it. The recommendation is to keep saved credentials per person and machine, so that nobody gets the password of someone else.

## Automations use VNC

Automations drive the console: it shows the physical screen before and without a sign-in and needs no credentials. The orchestrator opens its own shared VNC connection and offers it as a lease with screenshots, keys, text, an absolute pointer and the clipboard, at a fixed resolution. Workflows use it at 1280×800, and nobody else can give input until the run ends ([plan](../research/workflows-any-machine.md)).

Text is entered with keys from the table of the guest's keyboard layout (a VM setting, US by default), including Shift, AltGr and dead keys. When the layout can't produce a character, the step fails with a clear error before it types anything. It never types something else and never pastes by itself: the clipboard has its own permission, and not every program pastes with Ctrl+V. A workflow that wants to paste has steps for it. (Changed on 2026-12-23. Before, such characters were pasted.)

The clipboard needs libvirt 8.4 and QEMU 6.1 on the host, and a clipboard agent already running in the guest. It is offered only while that agent is connected.

An RDP sign-in on Windows client editions is expected to lock the console that VNC shows. An automation would then see the lock screen. The prototype has to test this. Which of the two goes first is decided after that.

## Considered Options

- **VNC as the only path.** Works for every VM, but has no sound and one screen, and uses a lot of bandwidth over remote links.
- **SPICE.** Rejected. RHEL 9 and 10 build QEMU without it, QEMU lists it as orphaned, and its web client had its last release in 2020. Its clipboard and resize need an agent in the guest anyway. SPICE devices of imported machines are left alone. If such a machine's agent channel belongs to SPICE, the VNC console has no clipboard.
- **Apache Guacamole.** Another service, which decodes and encodes the screen again for each viewer. It is the last fallback if IronRDP falls short in Firefox.
- **The display sidecar's WebRTC bridge.** It forwards H.264 that scrcpy has already encoded and speaks Android's control messages.
- **RDP from QEMU itself (`qemu-rdp` on the D-Bus display).** It would need nothing in the guest, but it is early and has no H.264. Look at it again later.
- **KasmVNC.** It runs inside the guest, so it can't show QEMU's console.
- **A sidecar for consoles.** It would repeat the libvirt mount, the SSH keys and the lifecycle tracking the orchestrator already has.

## Consequences

- A VM needs VNC on a Unix socket, shared so that viewers and automations don't disconnect each other, and a tablet device for an absolute pointer. Rebroid gives both to the VMs it creates. For other VMs it offers them as an edit that applies at the next start.
- RDP needs the guest's address, from the guest agent or DHCP leases or entered by the user, and a network on which the host can reach the guest. On another host Rebroid changes no firewall; the operator docs will say what has to be reachable.
- The orchestrator carries the traffic, so its CPU and network use grows with the number of open consoles, and restarting it closes them.
- An agent opens only sockets in the directories it was given, as the orchestrator does on the local host. On an SSH host the path in the machine's live XML is used as is: the SSH user's permissions are the boundary.
- SSH hosts must allow forwarding for Rebroid's key. The suggested `authorized_keys` line keeps `restrict` and the forced `virt-ssh-helper` and adds `port-forwarding`. OpenSSH can't close TCP forwarding and keep Unix-socket channels:
  - In `authorized_keys`, `permitopen` rejects `none`, and any entry also restricts Unix-socket channels.
  - In `sshd_config` (checked on OpenSSH 10.0), `AllowTcpForwarding no` or `remote` and any `PermitOpen` entry refuse them too.
- Rebroid therefore suggests, as optional hardening, a `Match` block for the SSH user with `AllowTcpForwarding local`, `AllowStreamLocalForwarding local`, `PermitListen none`, no X11 and no tty. A leaked key can still open TCP connections from the host, which it can already do as root through libvirt.
