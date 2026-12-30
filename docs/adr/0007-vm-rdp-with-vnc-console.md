# VMs are controlled over RDP, with QEMU's VNC as the console and recovery path

Status: accepted.
The VNC console and RDP are built.
RDP has not been tried on a real guest yet.
(Amended 2026-12-22: SPICE used to be a second everyday protocol.
Amended 2026-12-24: RDP was built without the prototype that was planned first.
Amended 2026-12-30: VNC no longer sends one frame for each round trip, and is encoded as H.264 beside QEMU.
The console has sound, can take the clipboard over from SPICE, and administrators can offer guest tools.)

People control a **Virtual machine** in the browser in two ways:

- **VNC, the console.** QEMU's built-in VNC server shows the machine's own screen.
  It needs nothing in the guest, so it serves the operating system install, the firmware and boot screens, and repair when the guest has no network.
  Any QEMU machine can have it.
  It shows one screen.
  Its sound comes from the machine's sound card, if it has one (see [Sound](#sound)).
  QEMU sends it without loss, because libvirt's XML can't turn on its lossy mode.
  That is too slow for everyday work over the internet, so Rebroid encodes it as video where it can (see [Video](#video)).
  QEMU sends about 33 frames a second at most, and looks for changes less and less often while the picture stands still, down to once every 3 seconds.
  By itself it sends one frame for each round trip, so Rebroid asks for the next one beside QEMU (see [The route](#the-route)).
- **RDP, the better path where the guest offers it.** The guest's own RDP server sends compressed video and sound, played by IronRDP's WebAssembly client.
  Windows Pro, Enterprise, Education and Server have one built in.
  A Linux guest needs GNOME Remote Desktop in its headless single-user mode, because IronRDP refuses the redirection of the multi-user mode, or xrdp 0.10.7 or newer, because older ones have known holes.
  The console stays one switch away on the same page.

Rebroid installs and changes nothing in a guest: the user turns its RDP server on, and runs the installer of the [guest tools](#guest-tools).
Windows Home can't host RDP and keeps the console.

## The route

The browser opens a WebSocket at the edge for a **Console session**.
The session is single use and bound to the user, the host, the libvirt UUID and the VM's current run.
The orchestrator asks the web app to authorize the browser before it accepts the WebSocket, checks access again while the console is open, and passes the bytes to the target.
Both protocols use the same sessions.

- **VNC** goes to QEMU's Unix socket and is rendered by noVNC.
  Rebroid does the VNC sign-in itself, so the browser never sees a VNC password, and it drops input and clipboard messages the session doesn't allow.
  A VNC server sends a frame only when it is asked, so a distant viewer got few: over 200 ms about 3 a second.
  RFB has an extension for that, continuous updates, which noVNC speaks and QEMU doesn't.
  Rebroid adds it where it opens QEMU's socket, which is in the agent on a host that has one, and in the orchestrator for other VNC servers without it.
  It asks for the next frame when the viewer's connection has almost carried the last one.
  The viewer's answers show how fast that connection is, so a slow one is kept busy without a queue of old pictures.
  Rebroid also keeps QEMU from looking for changes less often, with a key release that QEMU drops before the guest, and sends the image of the pointer only when it changed, because some guests set it at every move.
  Over SSH the way to the host still costs a round trip for each frame, and there is no video.
- **RDP** goes to port 3389 of the guest.
  For another port, SSH or a VNC server in the guest, a user links a **Remote desktop** (ADR-0012), which uses the same sessions.
  The orchestrator opens TLS to the guest, hands the certificate to IronRDP (the RDCleanPath message) and then copies bytes.
  There is no view-only mode, because that would mean reading RDP input in the orchestrator.
  So RDP needs both rights, to control the console and to use its clipboard.

**Which server answered.** Rebroid looks for the guest's address in the DHCP leases, then in the host's ARP table, then asks the guest agent, and takes only addresses on the machine's own network cards.
An administrator can enter one instead.
A guest can still claim an address that is not its own, so only the certificate tells who answered.
The first one a session uses is remembered with the machine.
After that another certificate opens nothing until a person trusts it on the machine's page.

No port is opened on the host or the LAN.
How the target is reached depends on the **Host**:

| Host                         | VNC                                                                             | RDP                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Local                        | A read-only mount of `/var/lib/libvirt/qemu`, where libvirt creates the sockets | The stream relay connects to the guest from the host's network namespace. Without the relay, RDP is not offered |
| With an **Agent** (ADR-0010) | The agent opens the socket, signs in and relays the bytes                       | The agent finds the guest's address and connects to it, also from the host's network namespace                  |
| Over SSH, not recommended    | A Unix-socket channel on one shared SSH connection                              | A TCP channel on the same shared SSH connection                                                                 |

**Why RDP is relayed.** libvirt's forwarding rules reject traffic from the orchestrator's container to a guest on a NAT network.
With libvirt's nftables backend, an allow rule in another table can't override that reject, and a rule inside libvirt's own table is lost when libvirt writes its rules again. libvirt permits traffic from the host itself, so a process in the host's network namespace makes the connection.
On the local host that is the stream relay, a small process without privileges, engine socket or stored secrets (ADR-0009), and not the firewall agent, which holds `NET_ADMIN`.
On another host it is the agent, whose container therefore uses the host's network.
An agent installed with an older command reaches no guest on a NAT network until it is installed again.
That libvirt lets these connections through, with both of its firewall backends, is read from its rules and not tried.

## Video

QEMU packs each picture without loss.
For a desktop of 1520×1040 that is about 180 kB, however little a person would miss, so a window dragged over an upload of 30 Mbit/s came at 19 pictures a second, over 5 Mbit/s at 3, and over 1.5 Mbit/s at 1. noVNC decodes H.264 in the browser (RFB's Open H.264 encoding), and QEMU can't send it.
So a program of Rebroid's own does, `rebroid-screen-encoder`:

- It runs beside QEMU, in the agent or the orchestrator, once for each viewer.
  It opens a second connection to the machine's VNC socket and takes raw pixels there, which cost QEMU next to nothing and never leave the host.
- Large changes go out as H.264.
  Small ones, such as typing, go as exact pixels, and so does the whole screen once it has rested for a fifth of a second.
  So text is never left blurred.
- The viewer's answers say what its connection carries, and the video keeps to that.
  The same window came at 25, 21 and 21 pictures a second over the three connections, with 1 to 2.5 Mbit/s.
- QEMU's own connection stays for input, the clipboard, the pointer and the size of the screen, and draws again if the program fails.
  A viewer that can't decode H.264, or asks for exact pictures, gets what QEMU sends.
- x264 encodes on the CPU.
  With a GPU in the container the program uses VAAPI, and x264 when that fails.
  VAAPI has not been tried on a real GPU yet.

**Why a program of our own.** The browser's part speaks RFB, and the pictures need QEMU's framebuffer, a choice between video and exact pixels for each update, and an encoder that adds no delay.
The `ffmpeg` command holds a picture back, and GStreamer or a whole VNC server would bring much more into the image.
The program is about 700 lines of C over FFmpeg's libraries, runs without privileges in a process of its own, and can crash without taking a console with it.

**Not over SSH.** The raw pixels would have to cross the network first, more than a gigabit a second of them.
SSH stays a way to repair machines, and the console says so.

## Sound

libvirt connects the sound card of a machine to QEMU's VNC server by itself, and QEMU has a message for it.
It sends plain samples, 1.5 Mbit/s in stereo, which is more than the video takes.
So `rebroid-sound-encoder`, a second small program in C, makes Opus of them at 96 kbit/s:

- Like the video's, it runs beside QEMU, once for each viewer, over a connection of its own.
  It leaves out silence, and it ends when the viewer turns the sound off.
- The packets travel between the messages of the console's WebSocket, in QEMU's own message, under an encoding number that only Rebroid's browser code lists.
  So an older agent or browser gets no sound and no error.
- Packets that a slow connection can't carry are dropped, because late sound is worse than a gap.
- The browser decodes Opus itself (WebCodecs), with the player that RDP has.

There is no sound over SSH, for the reason that there is no video.

## Guest credentials

Rebroid never creates an account in a guest.
People sign in with an account that already exists there.
(Changed on 2026-12-23.
Before, Rebroid was to create a separate guest account for RDP.)

The user types the user name and password for each connection, and Rebroid stores them nowhere unless the user saves them.
They reach the guest through the TLS session that the orchestrator holds.
A guest that chooses CredSSP gets them encrypted inside it; with TLS alone they pass through the orchestrator in the clear, though it copies the bytes without reading them.
Since 2026-12-26 an account can save a sign-in of its own for a linked **Remote desktop** (ADR-0012), sealed with the orchestrator keyring (ADR-0006).
(Amended 2026-12-27: also for the machine's own RDP on port 3389.
The choice counts for the address that an administrator entered, or for the found one, and is void after that address changes.)

IronRDP signs in from the browser, so a saved password still reaches that browser.
Saving therefore protects the disk, not the password from the people who may use it.
So a saved one belongs to one person and reaches nobody else's browser.

## Automations use VNC

Automations drive the console: it shows the physical screen before and without a sign-in and needs no credentials.
The orchestrator opens its own shared VNC connection and offers it as a lease with screenshots, keys, text, an absolute pointer and the clipboard, at a fixed resolution.
Workflows use it at 1280×800, and nobody else can give input until the run ends.

Text is entered with keys from the table of the guest's keyboard layout (a VM setting, US by default), including Shift, AltGr and dead keys.
When the layout can't produce a character, the step fails with a clear error before it types anything.
It never types something else and never pastes by itself: the clipboard has its own permission, and not every program pastes with Ctrl+V.
A workflow that wants to paste has steps for it.
A `keymap` in the machine's XML makes QEMU translate the keys once more, so the text comes out wrong.
(Changed on 2026-12-23.
Before, such characters were pasted.)

The clipboard needs libvirt 8.4 and QEMU 6.1 on the host, and a clipboard agent already running in the guest.
It is offered only while that agent is connected.

The agent of a guest talks to one channel, which belongs either to SPICE or to QEMU's own clipboard.
Machines made in virt-manager give it to SPICE.
A person who may set up the console can move it to QEMU (**Use clipboard in Rebroid**).
It is a step of its own and not part of the setup, because SPICE viewers lose the clipboard with it.
The rest of SPICE stays, and the change applies after a shutdown and a start.

Over RDP, the browser decides when a page may read the clipboard.
Chromium allows it at any time once a person agreed, so there IronRDP's component keeps both sides alike.
Firefox and Safari allow it only during a paste.
So Rebroid catches the paste shortcut, gives the guest what the browser hands over, and only then sends the keys.
What the guest copied is written at the next click or key, when those browsers allow it.

## Guest tools

Windows has no drivers for virtio and no agents of its own, so without them it has no clipboard in the console and no fast disk or network.
The official source is the virtio-win project on GitHub, which Red Hat builds.
Its releases there hold no ISO image; its README leads to one on fedorapeople.org, for which it publishes no checksum.

- **Nothing is bundled.** An administrator approves an ISO image in a storage of the host, or has Rebroid download one, by default from that link.
  Rebroid shows the SHA-256 of what came, and refuses another one if the administrator entered it.
  It never fetches a newer image by itself.
- **Everyone who can see a machine may insert an approved disc.** The approval is the decision, so it needs no permission of its own.
  They choose only among the approved discs of that host, by an id, and never a path.
  Another disc in the drive comes out only after a confirmation.
- **Rebroid only puts the disc in the drive.** What runs in the guest is the choice of the person who is signed in there.

An RDP sign-in on Windows client editions is expected to lock the console that VNC shows.
An automation would then see the lock screen.
So the workflow goes first, which was the recommended answer.
Once a workflow uses the console and keeps other input out, RDP is refused and an open RDP session closes.
While an automation lets people type, opening RDP asks first.
A person who may stop the workflow can do so from the page.
Whether Windows locks the console this way still has to be tried.

## Considered Options

- **VNC as the only path.** Works for every VM, but has one screen, and no files or sign-in of the guest.
  Without Rebroid's encoders it also has no sound and uses a lot of bandwidth over remote links.
- **SPICE.** Rejected.
  RHEL 9 and 10 build QEMU without it, QEMU lists it as orphaned, and its web client had its last release in 2020.
  Its clipboard and resize need an agent in the guest anyway.
  SPICE devices of imported machines are left alone, except for the agent channel when a person moves it to the console.
- **A remote desktop gateway.** Another service, which decodes and encodes the screen again for each viewer.
  It is the last fallback if IronRDP falls short in Firefox.
- **The display sidecar's WebRTC bridge.** It forwards H.264 that scrcpy has already encoded and speaks Android's control messages.
- **WebRTC for the console.** What Android uses.
  It drops late pictures where a WebSocket has to deliver them, but needs a UDP port on every host, a signalling path and a second player in the browser.
  Look at it again if the video over WebSockets falls short on connections that lose packets.
- **RDP from QEMU itself (`qemu-rdp` on the D-Bus display).** It would need nothing in the guest, but it is early and has no H.264.
  Look at it again later.
- **A VNC server for the web in the guest.** It runs inside the guest, so it can't show QEMU's console.
- **A sidecar for consoles.** It would repeat the libvirt mount, the SSH keys and the lifecycle tracking the orchestrator already has.

## Consequences

- A VM needs VNC on a Unix socket, shared so that viewers and automations don't disconnect each other, and a tablet device for an absolute pointer.
  Rebroid gives both to the VMs it creates.
  For other VMs it offers them as an edit that applies at the next start.
- RDP needs the guest's address and a network on which the host can reach the guest.
  A guest on a macvtap or isolated network may not be reachable from its own host.
  Rebroid changes no firewall for it.
- **A known limit over SSH.** The stream relay and the agent refuse addresses of their own host.
  Over SSH Rebroid can't tell that an address belongs to the host itself, so a guest that claims one could lead a first connection to the host's own RDP server, if it has one.
  The remembered certificate has to catch this.
- The images carry FFmpeg's encoder, x264, libopus and the drivers of AMD and Intel GPUs, about 100 MB to download, most of it the drivers.
- The orchestrator carries the traffic, so its CPU and network use grows with the number of open consoles, and restarting it closes them.
- An agent opens only sockets in the directories it was given, as the orchestrator does on the local host.
  On an SSH host the path in the machine's live XML is used as is: the SSH user's permissions are the boundary.
- SSH hosts must allow forwarding for Rebroid's key.
  The suggested `authorized_keys` line keeps `restrict` and the forced `virt-ssh-helper` and adds `port-forwarding`.
  OpenSSH can't close TCP forwarding and keep Unix-socket channels:
  - In `authorized_keys`, `permitopen` rejects `none`, and any entry also restricts Unix-socket channels.
  - In `sshd_config` (checked on OpenSSH 10.0), `AllowTcpForwarding no` or `remote` and any `PermitOpen` entry refuse them too.
- Rebroid therefore suggests, as optional hardening, a `Match` block for the SSH user with `AllowTcpForwarding local`, `AllowStreamLocalForwarding local`, `PermitListen none`, no X11 and no tty.
  A leaked key can still open TCP connections from the host, which it can already do as root through libvirt.
