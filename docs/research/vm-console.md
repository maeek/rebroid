# VM console in the browser (spike 02)

Answers [issue 02](issues/virtual-machines/issues/02-console-path.md) for the [virtual machines spec](issues/virtual-machines/spec.md), phases 3 and 4. Researched and prototyped 2026-12-16/17.

## Summary

**Decision ([ADR-0007](../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md)):**
- People control VMs over **RDP** (guests with an RDP server) or **SPICE** (guests with the SPICE agent, on hosts whose QEMU has SPICE).
- QEMU's **VNC** is the baseline that every VM always has, used for the OS install, boot and firmware screens, and as the fallback when the remote desktop fails.
- VNC stays lossless.

The rest of this document is the spike as researched. Where it calls VNC the baseline, that means the always-available console, not the everyday control path.

**Baseline: QEMU's own VNC server on a Unix socket, piped by the orchestrator over a WebSocket to noVNC in the browser.** Every QEMU VM can have it with no guest setup. The proxy is a byte pipe that understands only the RFB handshake and client messages. It runs in the orchestrator, which already holds the libvirt and SSH connections, sits behind a new edge route and is authorized by web the way the Docker terminal is. Remote hosts carry it over an SSH channel. Automations use their own RFB connection to the same VNC server, shared with any viewer: screenshots, scancode keyboard input and absolute pointer input, at a fixed resolution set with `SetDesktopSize`.

**Follow-ups, in order:**
1. **SPICE through spice-html5.** Reuses the same per-channel pipe, adds audio playback, agent clipboard, file upload and agent resize. spice-html5 is unreleased but active in 2026. SPICE is gone from RHEL 9/10 hosts.
2. **RDP to the guest's own server** (Windows Pro and Server, xrdp, GNOME Remote Desktop) through IronRDP's WebAssembly client. The orchestrator acts as its RDCleanPath gateway and reaches the guest over SSH `direct-tcpip` on remote hosts. This is the high-quality path for Windows: H.264/RemoteFX, audio, clipboard, resize and multiple monitors.
3. **Watch, don't build:** libvirt's `<graphics type='rdp'>` with `qemu-rdp` (QEMU D-Bus display behind an RDP server, libvirt 11.1+). It would give RDP quality without guest setup, but `qemu-rdp` is 0.1.x and not packaged by the distributions Rebroid supports.

**Rejected:** Apache Guacamole, because it adds a C service and re-encodes server-side, and its SPICE support is unreleased. The display sidecar's WebRTC bridge, because it is built around pre-encoded H.264 from scrcpy, Android control messages and a published UDP port. KasmVNC, because it replaces a desktop's VNC server and can't serve QEMU's console.

The prototype confirmed every claim the baseline depends on except the host-specific ones: where libvirt puts its sockets, AppArmor and SELinux, the SSH user's access to them, and the `authorized_keys` options. Those need one session on a real Linux KVM host before the console spec is written. See [Verify on a KVM host](#verify-on-a-kvm-host).

## 1. Options compared

### 1.1 QEMU VNC + WebSocket pipe + noVNC (baseline)

**Sources.**
- noVNC: [releases](https://github.com/novnc/noVNC/releases), [LICENSE](https://github.com/novnc/noVNC/blob/master/LICENSE.txt), [`@novnc/novnc` on npm](https://registry.npmjs.org/@novnc/novnc).
- QEMU: [`ui/vnc.c`](https://gitlab.com/qemu-project/qemu/-/raw/master/ui/vnc.c), [invocation](https://www.qemu.org/docs/master/system/invocation.html), [VNC security](https://www.qemu.org/docs/master/system/vnc-security.html).
- libvirt: [graphical framebuffers](https://libvirt.org/formatdomain.html#graphical-framebuffers).

**State of the projects.**
- **noVNC.** Licence MPL-2.0, with BSD, MIT and OFL vendored parts. Releases: 1.7.0 on 2026-04-28 (the npm package is now ESM, `exports: ./core/rfb.js`), 1.6.0 on 2025-03 (H.264 and Zlib). About 118 commits in 2025, 37 in 2026, and the latest on 2026-12-16.
- **The 1.7.0 tarball still has a top-level `await`** (the H.264 probe in `core/util/browser.js`). It breaks some bundlers ([#1943](https://github.com/novnc/noVNC/issues/1943)) and can hang module load on some Android Chromium builds. [#2053](https://github.com/novnc/noVNC/pull/2053) removed it on master (2026-05-23), but no stable release has the fix. Pin a master commit, an npm `dev` build or a later release, or load noVNC as a separate ESM chunk. The prototype loaded 1.7.0 unbundled as a native module without trouble.
- **QEMU's VNC server:**
  - Encodings: Raw, Hextile, Zlib, Tight, Tight-PNG, ZRLE and ZYWRLE. JPEG is used only inside Tight, and only when `lossy=on`. There is no H.264.
  - Pseudo-encodings and messages: QEMU Extended Key Event (raw scancodes), QEMU audio (-259), DesktopSize and ExtendedDesktopSize with `SetDesktopSize` (QEMU 6.0, forwarded to the display device as ui-info), extended clipboard (QEMU 6.1, through the QEMU clipboard and `qemu-vdagent`), LED state and XVP power control.
  - A display head gets one VNC server, so there are no multiple monitors.
  - VNC password authentication is DES with 8 characters, and QEMU's own docs recommend a Unix socket plus SSH instead.

**Feature fit.**

| Concern | Result |
|---|---|
| Latency | Unix-socket handshake 30 ms. First full 1024×768 frame in 80–150 ms. SSH channel open on an existing connection about 40 ms (both on loopback under emulation; see §2). Input latency is network RTT plus QEMU's refresh tick, which is 30 ms by default and grows while the screen is idle. |
| Host CPU | Encoding runs in QEMU's VNC worker thread, about 6 % of a core for a scrolling text console and 15 % (lossy) to 51 % (lossless) for a full-screen noise worst case. The Node pipe costs 3–4 % of a core at 27 MiB/s. All figures are inflated by TCG under Rosetta; treat them as relative. |
| Bandwidth | Lossless Tight for full-screen noise: ~27 MiB/s. With `lossy=on`: ~4.4 MiB/s. Text scrolling: ~0.4 MiB/s. libvirt's XML has no `lossy` setting (see [Open questions](#open-questions)). |
| Keyboard | noVNC sends QEMU Extended Key Events built from `KeyboardEvent.code`, so keys are physical scancodes and the guest's layout applies. The prototype confirmed this from noVNC and from a Node client. IME and composition input (CJK, some dead-key setups) isn't sent: noVNC acts only on keydown and keyup. Text that has no key needs the clipboard. |
| Clipboard | Text clipboard through the extended clipboard, which needs a `qemu-vdagent` channel in the domain and `spice-vdagent` in the guest. Not verified: the prototype guest had no desktop. Without the agent, noVNC's plain cut-text is Latin-1 only. |
| Audio | None. QEMU can send audio over VNC, but noVNC doesn't implement it. |
| Resizing | `SetDesktopSize` works when the display device and the guest driver follow ui-info. Verified with virtio-gpu and the Linux framebuffer console: 1280×800 changed to 1024×768. Otherwise noVNC scales on the client side. |
| Multiple monitors, USB | No. |
| Licence | MPL-2.0 (file-level copyleft) with AGPL-3.0 Rebroid: fine as an unmodified dependency, and modified noVNC files would stay MPL. |
| New services or images | None. The orchestrator gets a console subdomain, web gets a viewer component, and the edge gets one route. |
| Code | Orchestrator: an RFB-aware pipe of about 300 lines (handshake, input filtering, session admission), plus about 500 lines of RFB client for automations (Raw and Zlib or ZRLE, keys, pointer, `SetDesktopSize`). Web: a noVNC wrapper and toolbar of about 300 lines, and a session route of about 200. Edge: one `location`. |
| Viewer grant | Yes, as for the Docker terminal and display viewer: the orchestrator admits the WebSocket only after web authorizes the browser's session cookie and origin against a console session bound to owner, host, UUID and domain run identity, rechecks periodically and closes on revocation (§3.3). |
| Automations | Yes. QEMU serves any number of shared clients on one framebuffer. The prototype ran noVNC and a Node RFB client side by side: the client took screenshots, typed with scancodes and resized to a fixed resolution, directly and through SSH. |
| Local | `<listen type='socket'>` (libvirt 2.0+). Connect with `net.connect(path)`. |
| Remote | ssh2 `openssh_forwardOutStreamLocal(path)` on the host's SSH connection. Verified in the prototype. It needs streamlocal forwarding allowed for Rebroid's key (§3.4). |

### 1.2 SPICE through spice-html5

**Sources.** [spice-html5](https://gitlab.freedesktop.org/spice/spice-html5) (read by `git clone`), spice-server `server/reds.cpp`, QEMU `ui/spice-core.c`, the [RHEL 9 virtualization changes](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/considerations_in_adopting_rhel_9/assembly_virtualization_considerations-in-adopting-rhel-9), [spice-vdagent](https://gitlab.freedesktop.org/spice/linux/vd_agent).

**State of spice-html5.**
- Licence LGPL-3.0-or-later. The last tag is 0.3.0 (2020-09). After almost nothing from 2021 to 2025, 55 commits landed between January and November 2026: display, stream and cursor fixes, scancodes and `typeText`. It is active again but has no release, so Rebroid would vendor a pinned commit.
- Implemented:
  - images in QUIC, LZ and JPEG (not GLZ or LZ4);
  - MJPEG and VP8 streams through MediaSource;
  - Opus playback;
  - agent clipboard (UTF-8 text);
  - agent resize;
  - file upload to the guest.
- Not implemented: multiple monitors, microphone, USB redirection and smartcards.

**Alternatives.**
- Older web SPICE clients are abandoned: eyeos/flexVDI/Open365 `spice-web-client`, last pushed in 2019–2024.
- The Rust `spice-client` crate (WASM) is GPL-3.0, so it cannot be combined with AGPL code. `spice-rs` is a placeholder.
- Guacamole's native SPICE (guacamole-server PR #688, built on spice-gtk) merged on 2026-12-07 but isn't released.

**Server side.**
- QEMU: `-spice unix=on,addr=<path>`. libvirt: `<listen type='socket'>`.
- Authentication: a single ticket (`passwd`, `passwdValidTo`) or `disable-ticketing`.
- **One socket per channel.** The client opens main, display, inputs, cursor and playback as separate connections. The prototype's spice-html5 opened four WebSockets, which the bridge mapped to four socket connections.
- **SPICE is absent from RHEL 9 and 10 and their clones.** It is deprecated in 8.3, removed in 9, and `qemu-kvm` obsoletes `ui-spice`. Debian, Ubuntu and Fedora still ship it (Debian as `qemu-system-modules-spice`). So SPICE cannot be the baseline.

**Feature fit.**

| Concern | Result |
|---|---|
| Latency | Comparable to VNC. Four channel opens on connect: about 40 ms each on a shared SSH connection, or one handshake each if they aren't shared (750–950 ms each in the prototype). |
| Host CPU | spice-server's worker used 2.4 % in the noise test, but it sent **lossless bitmaps at 23–38 MiB/s** with virtio-gpu, and `streaming-video=all` and `jpeg-wan-compression=always` didn't reduce that. Stream detection and JPEG work on QXL draw operations, which the prototype didn't test. The browser decodes QUIC and LZ in JavaScript, which is the CPU hog the spice-html5 TODO names. |
| Keyboard | Scancodes from a code-to-scancode table. Layout-independent, same as VNC. |
| Clipboard | UTF-8 text through `spice-vdagent` (Linux) or spice-guest-tools (Windows). |
| Audio | Playback only (Opus). |
| Resizing | Through the agent (`MONITORS_CONFIG`). QEMU also maps client monitor configuration to ui-info for virtio-gpu. |
| Multiple monitors, USB | Not in spice-html5. |
| Licence | LGPL-3.0: fine with AGPL. |
| New services or images | None. The same pipe takes a per-channel WebSocket route. Vendor spice-html5 under `apps/web` and record it in `THIRD_PARTY_NOTICES.md`. |
| Code | Pipe: about 50 lines beyond VNC, with the handshake left to the client and per-channel admission against one session. Viewer: about 300 lines. Automations stay on VNC. |
| Viewer grant | Yes. Every channel WebSocket presents the same console session ID and is admitted like the first. The session is revoked as a whole. |
| Automations | Possible but not worth it: VNC is always present on the same VM. |
| Local and remote | Same as VNC. The proxy must **buffer client bytes until the SSH channel is open**: SPICE speaks first, and the prototype lost its link message until it queued early frames. |

### 1.3 Apache Guacamole (`guacd` + guacamole-common-js)

**Sources.** [guacamole-server](https://github.com/apache/guacamole-server), [the 1.6.0 release](https://guacamole.apache.org/releases/1.6.0/), [PR #688](https://github.com/apache/guacamole-server/pull/688).

**State.**
- Licence Apache-2.0. The latest release is 1.6.0 (2025-06-22): FreeRDP 3 and a parallel display encoder.
- SPICE is merged on main only (PR #688, 2026-12-07) and has no Unix-socket parameter.
- `guacamole-common-js` on npm is a third-party republish. `guacamole-lite` (a Node gateway) is maintained.
- `guacd` should reach a VNC Unix socket if `hostname` is the socket path, through libvncclient's `IsUnixSocket`. This is inferred from the code, not tested.

**Assessment.**
- guacd decodes every protocol on the server and re-encodes the screen as PNG, JPEG or WebP for each connection. Host CPU therefore grows with each viewer's screen changes, where VNC and SPICE grow with the guest's.
- It is a new C service and image, about 130 MB compressed.
- Keyboard translation depends on `server-layout` matching the guest, which is worse than passing scancodes.
- Each connection is a Guacamole-protocol stream, so the grant binding would work. But automations would need either their own VNC connection anyway or a Guacamole-protocol client.
- Its RDP is mature (FreeRDP 3, display-update resize, audio, drives). That is the one thing it does better than the follow-ups below, and IronRDP covers it with a thinner gateway.
- **Not recommended.** Keep it in mind only if IronRDP's web client proves inadequate in Firefox.

### 1.4 The display sidecar's WebRTC bridge

Read: [`webrtc-bridge/protocol.go`](../../apps/display-sidecar/webrtc-bridge/protocol.go), `video_input.go`, `src/modules/display/*`, [`deploy/compose.yaml`](../../deploy/compose.yaml).

How it is tied to Android and scrcpy:
- **Media in.** The Go bridge reads `RBD1` frames: an H.264 Annex-B stream that is **already encoded on the Android device** by scrcpy, plus Opus. It packetizes; it never encodes. A VM framebuffer would need a host-side encoder per VM (software x264, or VA-API where present), fed from an RFB client: a new process and roughly one core per 1080p30 stream without hardware.
- **Input.** The `rebroid-control` data channel carries scrcpy control messages, translated in `display-control.service.ts`. VMs need RFB key and pointer events instead.
- **Sessions.** Sessions are keyed by `appId`, `runtimeId` and the ADB serial (`display-session-shape.ts`), and admission checks device ownership.
- **Network.** WebRTC media uses a **published UDP port** (`DISPLAY_WEBRTC_UDP_PORT`, 40000/udp). That conflicts with the VM rule that the console exposes no ports. The WebSocket fallback avoids the port but brings back all of the above.

**Verdict.** Too tied to reuse. Shared pieces are worth extracting later, per ADR-0002: the viewer frame, toolbar and capability model in web, and the access-recheck pattern. WebRTC for VMs is worth reconsidering only if video-heavy desktop use becomes a goal; then QEMU's D-Bus display with a GStreamer H.264 encoder, or RDP, would be the source, not scrcpy.

### 1.5 Other options found

- **RDP to the guest via IronRDP.**
  - Sources: [IronRDP](https://github.com/Devolutions/IronRDP), MIT or Apache-2.0, very active (crate 0.18.0 on 2026-12-14, npm `@devolutions/iron-remote-desktop` 0.12.1).
  - The WASM web component supports NLA/CredSSP, RemoteFX, clipboard, audio, display control (resize) and drive redirection.
  - Browsers can't open TCP, so it speaks **RDCleanPath** to a WebSocket gateway. The gateway does X.224 and TLS setup and then pipes bytes. Devolutions Gateway (Apache-2.0) is one; a Node implementation in the orchestrator is small (about 300 lines on `ironrdp-rdcleanpath`'s published ASN.1 messages).
  - The guest needs an RDP server:
    - **Windows:** Pro, Enterprise, Education or Server; Home cannot host RDP.
    - **Linux:** xrdp 0.10.7 (Apache-2.0, released 2026-12-04), GNOME Remote Desktop (headless and system remote login since GNOME 46, persistent sessions in 47), or KDE krdp.
  - The guest's RDP port is reached from the orchestrator through the guest's IP on the libvirt network. Locally that needs a route from the orchestrator container to the libvirt bridge. Remotely it uses ssh2 `forwardOut` (direct-tcpip) from the host's sshd to `<guest-ip>:3389`, which needs `permitopen` for that address (§3.4).
  - The guest's RDP credentials are the user's, typed into the RDP client. Rebroid stores none.
- **libvirt `<graphics type='rdp'>` + `qemu-rdp`.**
  - libvirt 11.1.0 (2025-03). Sources: [qemu-display](https://gitlab.com/marcandre.lureau/qemu-display) (MIT, README "WIP") and the [libvirt series](https://patchew.org/Libvirt/20250316081841.3170078-1-marcandre.lureau@redhat.com/).
  - QEMU's D-Bus display (QEMU 7.0+, libvirt 8.4+) behind an IronRDP-based server: clipboard, Opus audio, resize and RemoteFX, with no guest setup. AVC, HEVC and AV1 are still TODO.
  - libvirt would start `qemu-rdp` on the host listening on TCP, which brings back a port. Whether it can listen on a Unix socket is unverified.
  - Not packaged on Ubuntu 22.04 or 24.04 or Debian 12 or 13. **Watch, don't plan.**
- **websockify** (LGPL-3.0): unnecessary, since the orchestrator pipes bytes itself.
- **Selkies, Neko and similar WebRTC desktop streamers** need an agent and a video encoder inside the guest. They are a different product: an in-guest remote desktop, not a console.

## 2. Prototype

The prototype code is throwaway and lives in the session scratchpad, not the repo: `console-spike/` (bridge.mjs, rfb-auto.mjs, start.sh, qemu.sh, measure.sh).

**Setup.**
- A Debian trixie amd64 container under podman on Apple Silicon (Rosetta), running QEMU 10.0 x86_64 with **TCG** (no KVM).
- The guest is the Debian 6.12 kernel booted to the initramfs busybox shell, first with `-device VGA` (text console 720×400), then `virtio-vga` with `modprobe virtio_gpu` (framebuffer console 1280×800).
- QEMU listens on `-vnc unix:/run/spike/vnc.sock` and `-spice unix=on,addr=/run/spike/spice.sock,disable-ticketing=on`. The container's sshd listens on 127.0.0.1.
- `bridge.mjs` (about 100 lines, `ws` + `ssh2`) serves noVNC 1.7.0 and spice-html5 master and pipes `/vnc`, `/spice`, `/ssh-vnc` and `/ssh-spice` WebSockets to the sockets, directly or via `openssh_forwardOutStreamLocal`.
- `rfb-auto.mjs` (about 180 lines) is a minimal automation client: RFB 3.8, None security, a shared connection, Raw encoding, QEMU Extended Key Events, `SetDesktopSize` and PNG output.

**Results.**

| Test | Result |
|---|---|
| noVNC 1.7.0, unbundled ESM, through the pipe | Connected in 7–24 ms. Physical keystrokes from the browser pane reached the guest (`ls` ran). Synthetic `insertText` input did not, which matches noVNC ignoring composition and text input events. |
| Automation client, Unix socket | Handshake 30 ms; first 720×400 frame 15–80 ms; 1024×768 in 80–150 ms (Raw, 3–4 MB). Typed `echo hello-from-rfb⏎` with scancodes, and the guest printed it. |
| Automation client through ssh2 streamlocal | Worked: screenshot and typing. A new SSH connection took 630–950 ms under emulation; a channel on an existing connection 40–55 ms (233 ms for the first). |
| Shared session | noVNC and the automation client were connected at the same time; the client typed `Ctrl-C` and `clear` while noVNC watched. |
| `SetDesktopSize` 1024×768 (virtio-gpu, fbcon) | The guest switched from 1280×800 to 1024×768. QEMU answered with ExtendedDesktopSize status 4 ("request forwarded") and then the new size. |
| spice-html5 master, through the pipe | Displayed the console over 4 channel WebSockets, locally and through SSH. The SSH path needed early-frame buffering. |
| CPU and bandwidth, noise (`cat /dev/urandom > /dev/fb0`, 1024×768) | VNC lossless: 27 MiB/s, VNC worker 51 %, pipe 3.7 %. VNC `lossy=on` at noVNC quality 6: 4.4 MiB/s, worker 15 %, pipe 2.4 %. SPICE through SSH: 23–27 MiB/s, worker 2.3 %, pipe (including ssh2 encryption) 9.6 %, sshd 3 %. |
| CPU and bandwidth, text scrolling | VNC: 0.4 MiB/s, worker 6 %, pipe 3 %. With no viewer connected, the worker drops to 0 %: QEMU encodes only for connected clients. |

**Not measured or verified:**
- real latency over a LAN or WAN;
- KVM-host CPU;
- a desktop guest: clipboard through `qemu-vdagent` and `spice-vdagent`, SPICE agent resize, audio, QXL with SPICE streaming;
- Windows guests (virtio-gpu `SetDesktopSize` with the virtio-win display driver);
- libvirt-generated socket paths and permissions, AppArmor and SELinux;
- `authorized_keys` option behaviour;
- Guacamole and IronRDP: not prototyped, since neither is the baseline.

## 3. Recommendation

### 3.1 Baseline

QEMU VNC on a Unix socket, the orchestrator's RFB-aware pipe, and noVNC.
- It works for every QEMU VM with no guest setup and no new service.
- It has the best licence and maintenance picture.
- It gives automations a scancode-level, fixed-resolution input and screenshot channel on the same server as the viewer.

### 3.2 Follow-up order

As decided in ADR-0007, SPICE and RDP are the primary control paths, not optional extras. VNC ships first because installs need it. The console page opens a VM's chosen remote desktop and offers the VNC console when that fails to connect.

1. **SPICE (spice-html5, vendored).** Low cost on top of the baseline: same pipe and grant, a second viewer component. It brings audio, UTF-8 clipboard and file upload where the guest runs `spice-vdagent`. Offered only when the host's QEMU has SPICE; the host health page shows it. It isn't a bandwidth improvement with virtio-gpu.
2. **RDP to the guest (IronRDP, orchestrator RDCleanPath gateway).** The real high-quality path for Windows and for Linux desktops with xrdp or GNOME Remote Desktop: H.264 and RemoteFX, audio, clipboard, resize and multiple monitors. It needs a guest IP (from the guest agent or DHCP leases), the guest's RDP credentials typed by the user, and on remote hosts `permitopen` for guest addresses. Check Firefox support before committing.
3. **libvirt RDP graphics with `qemu-rdp`.** Revisit when distributions package it and it can listen on a socket.

### 3.3 Where the proxy lives and how it authenticates

**The orchestrator**, in a `console` folder of the `virtual-machines` domain, with the transport in the `libvirt` adapter (ADR-0003). It already holds:
- the mounted libvirt directory;
- the per-host SSH key and pinned host key;
- the lifecycle events that end a console when the VM stops.

A new sidecar would need all three, and the pipe's cost is small (§2). The display sidecar stays Android-only (ADR-0002).

**Flow** (the Docker terminal pattern, plus display-viewer style session binding):
1. **Mint.** The browser asks the BFF for a console session for `(host, uuid)`. Web checks VM permissions and ownership, and the orchestrator creates a short-lived console session: ID, owner, host, UUID, **domain run identity**, protocol and capabilities (`view`, `control`, `clipboard`). The run identity is the libvirt domain `id`, which changes on every start, together with the graphics socket path from live XML.
2. **Connect.** The browser opens `wss://<edge>/console/vm/sessions/<id>` (and `.../spice/<channel>` for SPICE). A new edge `location ^~ /console/vm/` proxies to `rebroid_orchestrator` with WebSocket upgrade, no buffering and a 1 h timeout.
3. **Admit.** The orchestrator sends the cookie, host and origin to a new web route, `/api/internal/vm-console/authorize`, with the service secret, like `docker-terminal/authorize`. It admits the socket only if the account owns the session and still has the session's capabilities, and the session's run identity still matches the live domain.
4. **Keep checking.** It rechecks every 10 s and on account, permission and owner changes. It closes on revocation, on domain stop, restart or undefine, and when the session expires.
5. **Enforce in the pipe.** The orchestrator, not the browser:
   - does the RFB version and security handshake with QEMU;
   - offers the browser `None` security;
   - forces the shared flag, so one viewer can't disconnect others or an automation run;
   - drops `KeyEvent`, `PointerEvent`, QEMU key events and `SetDesktopSize` without `control`, and `ClientCutText` and extended-clipboard messages without `clipboard`.

   Server-to-client bytes are spliced untouched. RFB client messages are length-delimited, so the filter is small. SPICE gets per-channel admission and no message filtering in its first version (view-only SPICE would need inputs-channel filtering).

### 3.4 Remote hosts

- **One SSH connection per host for console channels**, opened on demand and shared by all consoles on that host, closed when idle, with the same key, pinned host key and timeouts as the libvirt transport.
  - `packages/libvirt-rpc`'s `connectSsh` owns its `ssh2` client privately. It needs a small sibling API to open channels on a session it shares, or the console adapter opens its own.
  - Per channel: `openssh_forwardOutStreamLocal(<socket path from live XML>)`.
  - Queue client bytes until the channel opens.
- **The suggested `authorized_keys` line must change.**
  - The foundation spec suggests `restrict,command="virt-ssh-helper qemu:///system"`. `restrict` disables all forwarding, including streamlocal.
  - Proposed: `restrict,port-forwarding,permitopen="none",command="virt-ssh-helper qemu:///system"`. `port-forwarding` re-enables channels, and `permitopen="none"` blocks TCP while streamlocal stays allowed. The forced command applies to session channels only.
  - The RDP follow-up changes `permitopen` to the guest networks.
  - This comes from the OpenSSH manual and is untested; verify it.
- **Which SSH user.** It must be able to connect to QEMU's sockets, which libvirt creates for the `qemu` (or `libvirt-qemu`) user. Root or a user in that group works; a plain `libvirt`-group user may not. Verify.

### 3.5 libvirt graphics XML Rebroid ensures

For VMs Rebroid creates, and offered as a one-click change for others (graphics changes need a restart):

```xml
<graphics type='vnc' sharePolicy='force-shared'>
  <listen type='socket'/>            <!-- or socket='…' under a directory Rebroid can reach; see open questions -->
</graphics>
<!-- SPICE follow-up, where the host's QEMU has it: -->
<graphics type='spice'>
  <listen type='socket'/>
  <image compression='auto_lz'/>     <!-- spice-html5 has no GLZ -->
</graphics>
<video><model type='virtio' heads='1' primary='yes'/></video>  <!-- ui-info resize; Windows needs virtio-win's display driver -->
<input type='tablet' bus='usb'/>     <!-- absolute pointer: noVNC and automations send absolute coordinates -->
<channel type='qemu-vdagent'>        <!-- VNC clipboard (libvirt 8.4+; verify) -->
  <source><clipboard copypaste='yes'/><mouse mode='client'/></source>
  <target type='virtio' name='com.redhat.spice.0'/>
</channel>
```

- **No password.** The edge grant is the authentication, and the socket is reachable only by root, the qemu user and the SSH user. VNC's DES password adds nothing. Never set `passwd=''`, which *disables* access.
- **No TCP `listen`, no `websocket=`, no `autoport` on an address.**
- **Outside VMs that listen on TCP:**
  - On a remote host, a listener on 127.0.0.1 is still reachable with `direct-tcpip` if `permitopen` allows 127.0.0.1.
  - On the local host the orchestrator can't reach the host's loopback. The UI offers to switch the console to a socket.
- **A VNC password set outside Rebroid** is handled by the pipe: it answers VNC auth itself using the password from `VIR_DOMAIN_XML_SECURE`. The secret never reaches the browser.
- **The SPICE and VNC channels coexist.** The qemu-vdagent and spicevmc channels share the `com.redhat.spice.0` port name, so a domain has one or the other: qemu-vdagent when VNC is the only console, spicevmc once SPICE is enabled. Verify.

### 3.6 What automations use

- **Primary.** The orchestrator's own RFB client, behind the phase 4 `screen` and `input` capabilities. It opens a shared connection through the same transport (socket or SSH channel) without a browser session. The automation run's reservation authorizes it, not a viewer grant.
  - Screenshots: `FramebufferUpdateRequest` with Raw locally, Zlib or ZRLE through SSH.
  - Keys: QEMU Extended Key Events with scancodes, so text needs a layout table per guest layout, US by default.
  - Pointer: absolute `PointerEvent` (needs the tablet).
- **Fixed resolution.** `SetDesktopSize` to the automation's resolution at preparation, then check the reported size.
  - If the guest doesn't follow (status other than forwarded, or no size change within a timeout), the adapter maps the automation's logical resolution to the framebuffer by scaling screenshots and input coordinates. Steps always see stable coordinates.
  - Viewers share the framebuffer, so a viewer sees the automation's resolution during the run, which matches how device viewers see what automations do.
- **Fallback.** libvirt `virDomainScreenshot` (stream) and `virDomainSendKey` when the VM has no VNC graphics, as the spec already says. The guest agent is only for shell and files.

## 4. Implied ADRs and spec changes (drafts)

### ADR-0007

Written as [ADR-0007](../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md), with RDP and SPICE as the control paths and VNC as the install and fallback console. The original draft below is kept for reference.

#### Superseded draft: The VM console is QEMU VNC on a Unix socket, piped by the orchestrator

> The browser console for **Virtual machines** is QEMU's built-in VNC server, listening on a Unix socket, piped over a WebSocket by the orchestrator, and rendered by noVNC. Every QEMU VM can have it without guest setup, no port is opened on the **Host** or the LAN, and the orchestrator already holds the libvirt directory, the SSH connection and the lifecycle events a console needs. The pipe does the RFB handshake and filters client messages by the viewer's capabilities; the browser never sees a VNC password. Automations open their own shared RFB connection to the same server for screenshots and input. SPICE (spice-html5) and RDP to the guest (IronRDP through an orchestrator RDCleanPath gateway) are later options on the same session and grant model.
>
> **Considered options:**
> - SPICE as the baseline: missing from RHEL 9 and 10 hosts, and spice-html5 is unreleased.
> - Apache Guacamole: a new C service that re-encodes per viewer, with SPICE unreleased.
> - The display sidecar's WebRTC bridge: built around pre-encoded H.264 from scrcpy and a published UDP port.
> - KasmVNC: replaces an in-guest VNC server.
> - A new console sidecar: would duplicate the libvirt mount, the SSH keys and lifecycle tracking.
>
> **Consequences:**
> - No audio, multiple monitors or USB on the baseline.
> - The clipboard needs `qemu-vdagent` and a guest agent.
> - IME input doesn't reach the guest.
> - Bandwidth is lossless unless `lossy` can be set.
> - Remote hosts need streamlocal forwarding for Rebroid's key.
> - The orchestrator carries console traffic, so its CPU and network budget grows with open consoles.

### ADR-0005 amendment

- Under Consequences: console traffic uses streamlocal (later TCP) channels on a per-host SSH connection, not the libvirt RPC connection. The suggested `authorized_keys` line keeps `restrict` but adds `port-forwarding,permitopen="none"`.
- Remove the agent container's "console tunnelling" from Considered options, or reword it, since SSH covers it.

### Spec changes

- **Parent spec, phase 3, console:** replace "method from spike 02" with:
  - VNC on a Unix socket through the orchestrator and noVNC;
  - the XML in §3.5, offered as a change for outside VMs;
  - capabilities `view`, `control` and `clipboard`;
  - keyboard and mouse always, clipboard with an agent.
- **Phase 4, step 1:** the orchestrator's RFB client, scancode text input with a per-VM keyboard layout setting, `SetDesktopSize` with a scaling fallback, a tablet device required for pointer steps, and libvirt screenshot and send-key as the fallback.
- **Phase 9 / later:** SPICE viewer, RDP via IronRDP, libvirt RDP graphics.
- **Shared UI:** the console frame shared with the device viewer (toolbar, fullscreen, capability-gated controls) is extracted when the VM console is built.
- **Foundation spec:**
  - the `authorized_keys` suggestion (§3.4);
  - the graphics summary (user story 29) includes the listen type and socket path, which the console needs;
  - lifecycle events end console sessions.
- **libvirt RPC package spec:** an API to open extra channels on a shared SSH session (`forwardOutStreamLocal` and, later, `forwardOut`).
- **Edge (`deploy/edge/nginx.conf.template`):** `location ^~ /console/vm/` to the orchestrator with WebSocket upgrade. **Web:** a console session BFF route, `/api/internal/vm-console/authorize`, and VM permission checks.
- **Glossary:** add **Console**: the browser view of a **Virtual machine**'s screen, keyboard and pointer, distinct from the serial console. Add **Console session**: one grant to open a console, bound to the owner, the VM and its current run.
- **`THIRD_PARTY_NOTICES.md`:** noVNC (MPL-2.0 and its vendored licences), and later spice-html5 (LGPL-3.0) and IronRDP (MIT or Apache-2.0).

## Open questions

### Verify on a KVM host

Ubuntu 22.04 and 24.04 with AppArmor, and Fedora or Debian with SELinux where available. One session settles all of these before the console spec:
1. **Socket path.** Where libvirt puts a generated socket for `<listen type='socket'/>`. Reading the source suggests the per-domain directory `/var/lib/libvirt/qemu/domain-<id>-<name>/vnc.sock`, which is **outside the mounted run directory**. Choose between:
   - setting `socket=` under the mounted directory (does the security driver label and allow it?);
   - mounting `/var/lib/libvirt/qemu` as well.
2. **SSH user permissions.** Can the remote user, root or not, connect to that socket?
3. **`authorized_keys`.** Does `restrict,port-forwarding,permitopen="none",command=…` allow `direct-streamlocal` and still keep TCP closed?
4. **Clipboard.** End to end, with `qemu-vdagent` (libvirt 8.4+) and `spice-vdagent`, on a GNOME guest and on Windows with virtio-win.
5. **Windows resize.** Does `SetDesktopSize` work with virtio-gpu (virtio-win display driver), and what happens on BIOS VGA and on QXL?
6. **Real numbers.** Bandwidth and CPU on a desktop guest over LAN and WAN, lossless.

### Decisions for the user

- **Lossy VNC: decided.** VNC stays lossless (ADR-0007). SPICE and RDP carry everyday remote use.
- **Local RDP reachability: decided** (ADR-0007).
  - On the local host, the firewall agent, which runs in the host's network namespace, opens the path to the guest's RDP port for the orchestrator only, and only while a session needs it.
  - To verify for the console spec: a narrow allow rule versus relaying from the host's namespace. With libvirt's nftables backend, an accept in another table can't override libvirt's reject, and rules placed inside libvirt's own table are lost when it reapplies them. The relay avoids both problems.
  - On remote hosts, Rebroid changes no firewall: the operator makes the guest reachable from the host, and the operator docs say what.
- **Automations: decided** (ADR-0007). They drive VNC and keep clipboard and arbitrary text:
  - Clipboard goes through `qemu-vdagent` and the guest's SPICE agent. On VMs that use SPICE, it goes through a minimal SPICE agent connection instead, because the agent's virtio port is taken. Verify that these two can't coexist.
  - Text is typed from a per-VM keyboard layout table, falls back to a clipboard paste, and otherwise fails clearly.
  - An automation transport over SPICE or RDP is added only if VNC can't deliver something.
- **Firefox.** Is IronRDP's web client good enough there? Check before committing to the RDP follow-up; fall back to guacd for RDP if not.
- **Sizing.** The orchestrator's concurrent-console budget at around a hundred VMs. A pipe costs little, but the orchestrator's network becomes the console path.
