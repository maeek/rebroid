# Streaming and capabilities: Android, Docker workspaces, virtual machines

2026-12-22. Research only: nothing here was built, run or measured on Rebroid. It builds on [ADR-0007](../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md), [ADR-0009](../adr/0009-container-workspaces.md), [ADR-0010](../adr/0010-host-agent.md), the [host agent spec](host-agent-spec.md) and [vm-console.md](vm-console.md).

How to read the claims:

- **[code]** read in this repository. **[src]** read in an upstream source, spec file or issue.
- **[claim]** a project's own statement or number. **[estimate]** our arithmetic or proposal.
- Section 15 lists what is not verified.

## 1. The recommendation

1. **Three capability profiles:** Android, Docker workspaces, Virtual machines. Any mix works. Plain Docker becomes the engine underneath, not a profile.
2. **Do not split the orchestrator.** Add one small unprivileged process beside the containers that opens their streams. It is the same code locally and in the host agent.
3. **Docker workspaces: Selkies, not KasmVNC.** Use the linuxserver.io images, which already contain it. Nothing is added to them. Rebroid serves its own pinned copy of the player from a second origin, so nothing from a container runs on Rebroid's.
4. **KasmVNC is the second engine,** only for `kasmweb/*` images a user enters themselves.
5. **Images with nothing inside:** a Selkies compositor in a sidecar container. Possible in principle, unproven. Prototype first.
6. **VM out of the box and recovery: QEMU's VNC, not SPICE.** RHEL 9 and 10 have no SPICE, and QEMU lists it as orphaned.
7. **VM, better path: RDP to the guest, played by IronRDP** in the browser. Built into Windows Pro and Server; xrdp or GNOME on Linux. H.264 in Firefox must pass a test first.
8. **Android: keep scrcpy, Pion and the current versions.** Fix the edges: no automatic fallback when UDP is blocked, a fixed bitrate, and a cut after one hour.
9. **WebSocket on port 443 is the path that always works,** also through the agent. WebRTC stays the faster path for Android. No WebTransport yet.
10. **Measure before promising.** Rebroid can't show today whether a stream is "stable and performant". The first phase adds the numbers and a test setup.

### Where the request's assumptions don't hold

| Assumption | What we found |
| --- | --- |
| SPICE is the one out-of-the-box VM path | RHEL's QEMU is built with `--disable-spice` ([9](https://gitlab.com/redhat/centos-stream/rpms/qemu-kvm/-/raw/c9s/qemu-kvm.spec), [10](https://gitlab.com/redhat/centos-stream/rpms/qemu-kvm/-/raw/c10s/qemu-kvm.spec)). QEMU 11.2 marks SPICE [Orphan](https://raw.githubusercontent.com/qemu/qemu/v11.2.0/MAINTAINERS). The web client spice-html5 had its last release in 2020. Its clipboard, file upload and resize need an agent in the guest anyway. In a browser with nothing in the guest it adds only sound. [src] |
| Reuse KasmVNC because Kasm images contain it | Right idea, wrong engine. A standalone Kasm image gives picture, input and clipboard, but no sound. KasmVNC 1.5 did add H.264, H.265 and AV1. linuxserver.io moved its images from KasmVNC to Selkies, which has sound, files, touch and sharing in one port. [src] |
| KasmVNC can serve any image | It is an X server that must run inside the image. It can't stream an unmodified image. [src] |
| The console player already speaks what workspaces expose (ADR-0009) | KasmVNC [left the RFB standard](https://github.com/kasmtech/KasmVNC/blob/master/README.md) and doesn't support ordinary VNC viewers. `packages/rfb` also rejects its extra messages. [src][code] |
| "Moonlight in a browser" for everything | Moonlight needs an encoder and an agent on the machine it streams. That is realistic for Selkies containers and for VMs with their own GPU. It is not possible over QEMU's VNC. |
| VM streaming mostly works | The path from the browser to a real QEMU has never been tested. It is also refused under `pnpm dev` by design (`apps/web/src/lib/dev-edge-rewrites.cjs`). [code] |

## 2. Capability profiles and the code split

### What an operator turns on

| Profile | Flags | Needs on the host | When turned off |
| --- | --- | --- | --- |
| Android | `feature.android`, which needs `feature.docker` | Docker, binder, display sidecar, UDP 40000 for direct video | Stops devices, keeps their data (as today) |
| Docker workspaces | new `feature.container-workspaces`, needs `feature.docker` | Docker. GPU optional. No published port | Stops workspaces, keeps home volumes |
| Virtual machines | `feature.virtual-machines` | libvirt and KVM, or an agent host. No Docker | Closes consoles, leaves guests running (as today) |

- `feature.docker` stays as the engine and the raw Docker admin pages. Turning on Android or workspaces turns it on.
- Today the flag code cascades only when turning off. It needs the opposite step too.
- A setup tile sets one flag today (`feature-flags.service.ts`, `usageSetupOptions`). Let a tile set several.
- The new flag is off on existing installs.
- Firewall, egress, backups, automations, OCR and AI stay separate options. Firewall and egress must stop depending on Android, because workspaces need them too.

### In the UI

The base is strong. A new kind is added to `MachineKindId` in `machine-kinds.ts`, and the compiler then lists the records that need it. The work is to let each kind bring its own parts:

- Setup shows three tiles. The New chooser, the Machines list, search, navigation and health show only enabled kinds.
- The Machines list moves out of `features/applications`, and each kind supplies its row, chooser card and detail page.
- All kinds share one player frame and one set of quality names (section 9).

### In the code

```text
kernel         flags, access, activity, ledger, admission, health, jobs, settings
backends       docker (engine only) │ libvirt              never import a kind
kinds          android │ container-workspaces │ virtual-machines   never import each other
cross-cutting  networking, registry, backups, automations  own ports, kinds implement them
streaming      sessions, grants, limits, relay             knows no kind
```

This is the capability kernel from [platform-redesign.md](platform-redesign.md). Each kind has one definition: flags and probe, health, jobs, limits, stream targets. Virtual machines are the model to copy, because they import only platform modules.

**Must change before a workspace is created:**

1. **Kind label.** Containers are recognised as Rebroid's by labels that mean "Android device". A workspace with those labels would look like an orphaned device. Add `com.rebroid.kind`; a missing label means `android`.
2. **Generic container spec.** `ApplicationContainerSpec` requires an ADB port and a ReDroid profile. A workspace needs image digest, environment, mounts, shared memory, CPU, memory, process limit, user, GPU and command.
3. **Network policy target.** It lives in the Android module. Networking should own it.
4. **Optional display sidecar.** `deploy/compose.yaml` starts it for everyone, the main service has `depends_on: [display-sidecar]`, and nginx names it in a static upstream. A VM-only install shouldn't need it. `deploy/edge/external-display.conf` already resolves an optional service per request, under a reserved `.internal` name. Use the same pattern.
5. **Quotas.** The open-machine ledger already counts VMs beside devices, but `feature.resource-quota` is owned by `android-apps` and described in device terms. Give it a neutral owner, register a workspace counter, and count workspace CPU and memory per user.
6. **Jobs that run whatever is enabled:** the sidecar probe, the Docker event watch, Android snapshots, the VM pulse timer, the firewall bootstrap. Start and stop them with their profile.

Modules can stay loaded when a profile is off. Nest's lazy modules can't hold controllers or gateways, and no measurement shows that memory is a problem.

## 3. Splitting the orchestrator: no

**Not by capability.** Two services behind nginx would share one SQLite database, which allows [one writer at a time](https://www.sqlite.org/wal.html). They would also share the open-machine ledger, admission, sessions and automations, which today rely on one process. The supervisor stops the whole container when any role exits, so there would be no isolation either. nginx already sends consoles straight to the orchestrator without passing through Next.js, so there is no speed to win.

**Split by trust instead.** The real problem is who touches untrusted bytes and networks. The root process with the engine socket joins every Android device network today (`createRuntimeBoundary` calls `connectOrchestratorToNetwork`) [code]. Workspaces must not repeat that.

| Part | Runs | Job |
| --- | --- | --- |
| Session module | in the orchestrator | Mint, authorize, revoke, limit, count and relay bytes. Never parses what a workspace sends |
| **Host stream process** (new) | unprivileged, own container from the same app image, like `firewall-agent`; in the agent it is the unprivileged media process | Joins workspace networks and opens the stream of a named container. Allows only named endpoints, adds the session token, and does any reading of Selkies messages. Listens only on a Unix socket. No engine socket, no database, no stored secrets: tokens arrive per session |
| Display sidecar | as today | Android only |

**The stream process must not become a bridge.** It sits on every workspace network, so a root workspace with raw sockets could try to route through it to another one. The Selkies project's own orchestrator, SealSkin, turns forwarding off on the container that does this job ([threat model](https://github.com/selkies-project/sealskin/blob/main/docs/threat-model.md)). [src] Required:

- `net.ipv4.ip_forward=0` and the IPv6 equivalent on the stream process;
- no `NET_RAW` or `NET_ADMIN` in workspaces;
- a test that one workspace can't reach another, or the stream process's own socket;
- small subnets from a range Rebroid sets. Docker's [default pools](https://docs.docker.com/engine/network/) hold 31 networks for the whole host, so one network per workspace runs out.

The same question exists today: the orchestrator joins every device network, devices have `NET_RAW` and `NET_ADMIN` (`docker-container-profile.ts`), and nothing in `deploy/` turns forwarding off [code]. Whether a device can use that is untested. Turn it off and test it in phase 0.

Joining no networks at all may be possible. Selkies can also listen on a Unix socket, beside the port the image sets [src], and a volume could carry that socket. Prototype A tries it. The container controls that folder, so the stream process must refuse symbolic links in it.

The orchestrator still copies bytes, so an orchestrator restart drops streams. Players must reconnect by themselves. That is acceptable for now.

**Move the relay out of the orchestrator when one of these is measured** [estimate]:

- event-loop delay p99 stays above 20 ms while streams run and falls when they stop;
- 64 streams need more than half a core;
- relayed traffic stays above about 200 MB/s;
- streams must survive an orchestrator restart.

Existing CPU figures cover one stream under emulation and don't settle this: 64 streams could cost well under one core or almost two. So the 16/32/64-stream test in phase 1 comes before any split. Keep the module free of the database and of kinds, so the move stays small.

Bytes are not the main risk to the event loop. Decoding screens for automations and slow synchronous SQLite queries are. Move RFB decoding to a worker thread before automations drive VMs. Add the fault guard and stall watchdog the display sidecar already has.

Others split the same way, by plane and not by workload: [Kasm](https://docs.kasm.com/docs/explanations/reference-architecture/planning-and-design/index.html), [Coder](https://coder.com/docs/admin/networking/workspace-proxies), [Guacamole](https://guacamole.apache.org/doc/gug/guacamole-architecture.html), [Proxmox](https://pve.proxmox.com/wiki/Service_daemons).

## 4. The chosen paths

| Machine and situation | Project | Protocol | Browser client | Licence | Installed where | Fallback |
| --- | --- | --- | --- | --- | --- | --- |
| **Container with a stream server inside** (linuxserver.io images) | Selkies 2.3.x | WebSocket, H.264 and Opus | Selkies web client, pinned, served by Rebroid from a second origin | MPL-2.0; image recipes GPL-3.0; x264 and x265 inside are GPL | Already in the image | Terminal |
| **`kasmweb/*` image** the user enters | KasmVNC 1.5.x | Kasm's own protocol over WebSocket | Kasm's noVNC fork, pinned | Server GPL-2.0; client MPL-2.0 and BSD; image terms unclear | Already in the image | Terminal. No sound, and the UI says so |
| **Image that exposes plain VNC** | the image's VNC server | RFB | noVNC (exists) | MPL-2.0 | Already in the image | Terminal |
| **Any GUI image, nothing installed** | Selkies as compositor in a sidecar. *Prototype first* | WebSocket | Selkies web client | MPL-2.0, with GPL encoders in the standard build | Sidecar container only | Terminal |
| **Container with a GPU** | same as above, encoder NVENC or VA-API | same | same | same | Host driver; assigned render node passed in | Software H.264 |
| **VM out of the box**, installer, boot, recovery | QEMU VNC | RFB over a Unix socket | noVNC 1.7 (exists) | QEMU GPL-2.0; noVNC MPL-2.0 | Nothing | Serial console |
| **Windows Pro, Enterprise, Education, Server** | Windows' own RDP server | RDP, H.264 where possible | IronRDP WASM + a small relay in Rebroid | MIT or Apache-2.0 | Nothing. RDP is turned on, plus two policies | VNC console |
| **Windows Home** | QEMU VNC | RFB | noVNC | as above | Nothing. Home [can't host RDP](https://learn.microsoft.com/en-us/windows-server/remote/remote-desktop-services/remotepc/remote-desktop-allow-access) | None. With a GPU: the low-latency row |
| **Linux VM, Xfce, MATE and other X11 desktops** | xrdp 0.10.2 or newer | RDP, H.264 in software | IronRDP | Apache-2.0 | xrdp and its audio module in the guest | VNC console |
| **Linux VM, GNOME 46 or newer** | GNOME Remote Desktop, headless single-user mode | RDP | IronRDP | GPL-2.0+ | Usually there; needs configuration | VNC console |
| **Linux VM, KDE** | xrdp with an X11 Plasma session | RDP | IronRDP | Apache-2.0 | xrdp in the guest | VNC console |
| **VM with its own passed-through GPU** (games, 3D) | Sunshine + moonlight-web-stream. *Later, opt-in* | Moonlight to the bridge, then WebRTC or WebSocket | moonlight-web-stream | GPL-3.0 | Sunshine in the guest (plus Virtual Display Driver on Windows); bridge on the host | RDP, then VNC |
| **Android** | scrcpy 5.1 + Pion 4.2 | WebRTC over UDP | Rebroid's viewer (exists) | Apache-2.0, MIT | scrcpy server pushed over ADB, as today | WebSocket + WebCodecs, **automatic (missing today)**. MSE only without WebCodecs |

Notes on the choices:

- **Codec default: H.264, 4:2:0, no B-frames.** Firefox has no HEVC over WebRTC. AV1 is an option where the host has a hardware encoder.
- **VNC limits are in QEMU, not in Rebroid.** About 33 frames a second at most, one round trip per frame, and no lossy mode in libvirt's XML. While the picture doesn't change, QEMU checks for changes less and less often, down to once every 3 seconds. The first change after a long still period can therefore be up to 3 seconds late; after that, each changed frame halves the pause ([vnc.c](https://raw.githubusercontent.com/qemu/qemu/v11.2.0/ui/vnc.c)). It can never be the smooth path.
- **RDP depends on versions.** Debian 13 ships xrdp 0.10.1 without x264; its backport 0.10.7 has it. Ubuntu 24.04 has 0.9.24, without H.264. [0.10.7](https://github.com/neutrinolabs/xrdp/releases/tag/v0.10.7) fixes 43 numbered vulnerabilities, so older versions are not acceptable. It also stops running as root, a breaking change: one-click setup must create the `xrdp` user or set another in `xrdp.ini`.
- **Licences of the encoders.** Standard Selkies builds link x264 and x265 ([licensing](https://github.com/selkies-project/selkies/blob/main/docs/licensing.md)). Users pulling linuxserver.io images get them from there. If Rebroid ships a sidecar with these binaries, GPL duties apply; a build without them exists. H.264 patents are a separate question. Serving only the web client is MPL-2.0. Not legal advice.
- **GNOME must use headless mode.** The multi-user mode hands sessions over by redirection, which IronRDP's web client refuses ([session.rs](https://raw.githubusercontent.com/Devolutions/IronRDP/master/crates/ironrdp-web/src/session.rs)).
- **virgl guests without passthrough** can show on VNC if the VM also has `egl-headless` graphics. RHEL's QEMU has no virgl.
- **A passed-through GPU's own output** is invisible to every host-side path. It needs software in the guest.

## 5. Docker workspaces in detail

**Why Selkies.** One TCP port, WebSocket by default, H.264 through WebCodecs, sound, clipboard, files, touch, input methods and several viewers. It has a [token API made for orchestrators](https://github.com/selkies-project/selkies/blob/main/docs/secure-mode.md): a master token sets a table of session tokens, each a controller or a viewer, and changes apply at once. A held key is released if its key-up is lost. The server can also listen on a Unix socket. [src]

**Images.** linuxserver.io publishes over 100 app images and desktops for amd64 and arm64. Their base image pins Selkies [2.3.1](https://raw.githubusercontent.com/linuxserver/docker-baseimage-selkies/master/Dockerfile). Start with a short list, pinned by digest: a browser, a desktop, an editor. Browser-only workspaces are presets of this, not a separate engine.

**Isolation, decided first because it shapes everything else.** The user, or a bad image, can be root inside the workspace. A page served by the container must never run on Rebroid's origin: its script could call Rebroid's API as the viewer. A sandboxed frame doesn't solve this:

- Without `allow-same-origin`, the frame has no real origin. The Selkies client then fails: it reads `localStorage` without protection and drops messages whose origin isn't its own ([selkies-core.ts](https://github.com/selkies-project/selkies/blob/main/web/selkies-web-core/selkies-core.ts)). Rebroid's own check (`browser-credentials.ts`) also refuses the socket. [src][code]
- With `allow-same-origin`, the frame has Rebroid's origin and the sandbox isolates nothing.

| Option | What it gives | Cost |
| --- | --- | --- |
| **1. Rebroid's pinned client on one second origin**, shared by all workspaces. *Recommended* | No container code runs in the browser. A fault in the client can't read Rebroid's pages | One more port, or one more fixed host name, and one more rule in an outside proxy. No wildcard DNS |
| **2. One origin per workspace** | Workspaces are also separated from each other. Required if a container's own page is ever shown. SealSkin's default | Wildcard DNS and certificate |
| **3. The pinned client on Rebroid's origin** | Simplest. SealSkin offers it as the "off" setting | A fault in the client runs with the viewer's sign-in |

How option 1 works [estimate until prototype A]:

- **The second origin serves two things only:** the client's files and the stream sockets. No API, no pages.
- **Single-use tickets, not cookies.** Rebroid's page mints a session and passes a ticket. This works for a second port and for a second host name. The socket accepts only that exact origin. Cookies ignore ports, so the relay strips them before anything reaches a container.
- **A second host name is stronger than a second port.** Browsers treat another port as the same site and still send the cookies. Rebroid refuses such calls under `/api/` (`csrf.ts`) [code]. Sign-in routes and Next.js server actions are not covered by that check and rely on their own. Prototype A must prove all three.
- **A small Rebroid page on the second origin** holds the client and passes toolbar messages, because the client accepts messages only from its own origin. The CSP must allow the frame (`frame-src` is `'self'` today), and the frame needs explicit permission for clipboard, microphone, gamepad and fullscreen.
- **Self-signed certificates:** the browser may ask for trust again on the second port, and a frame can't show that question. Users must install the exported certificate, or open the workspace in its own tab once.

Rules for every option:

- **Client and server versions match.** The pinned client is the one released with the server in the image. An image with another Selkies version is refused, or gets its own matching client.
- **Refuse everything else** in the host stream process: the container's own pages, `/api/switch`, `/api/tokens`, `/api/computer-use`, `/pelorus/`.
- **Stay in WebSocket mode.** WebRTC mode defaults to a third-party TURN server ([settings](https://github.com/selkies-project/selkies/blob/main/docs/settings.md)).
- **Always set our own random master token per run.** The images have no login by default. The browser never sees a Selkies token.

**What is enforced, and what is only a setting.** A root user in the container can change anything that runs there.

| Enforced outside the container | Only a setting inside it |
| --- | --- |
| Who connects, for how long, revocation | Viewer or controller role: the container's server applies it. Safe against the viewer, not against a root user in the workspace |
| Which endpoints exist, so upload and download can be switched off | Clipboard direction: it travels inside the data socket |
| Bandwidth, number of viewers | Printing, recording, audit events |

Enforcing the clipboard would mean reading Selkies' versioned messages in the host stream process. Leave that out at first and say so in the UI.

**What a workspace may do.** The image's [own security page](https://docs.linuxserver.io/selkies/user-guide/security/) says anyone who reaches the screen can become root and probe the network. Proposed defaults [estimate]; phase 3 needs them passing:

| Setting | Default | Note |
| --- | --- | --- |
| Capabilities | Drop all, add back only what the image's start-up needs. Never `NET_RAW`, `NET_ADMIN`, `SYS_ADMIN` | List found in prototype A |
| Privileged mode, engine socket, `seccomp=unconfined` | Never | Browsers inside must keep their own sandbox under Docker's default seccomp profile. Test it |
| `sudo` | Off (`DISABLE_SUDO`), with `no-new-privileges` | An administrator may allow it per image. The two exclude each other |
| `HARDEN_DESKTOP` | Off; on for a "locked" preset | It also removes terminals and file transfer |
| `START_DOCKER` | `false` | The image sets `true`, which matters only in privileged mode |
| `SELKIES_ALLOWED_ORIGINS` | The exact stream origin | The image sets `*` |
| Network | Internet yes, LAN no, other workspaces no | Firewall and egress rules as for devices |
| User namespaces | Not required | Docker's remapping is engine-wide and would affect Android devices. Not verified together |

A normal container shares the host's kernel. This is enough for curated images and trusted users, not for hostile code. **Custom images are for administrators only at first, and untrusted software belongs in a VM.** gVisor is a later option; whether these images, their GPU use and shared memory work under it is not verified.

**Limits.** Always set memory, CPU and process limits, and shared memory. Plan for one to two cores per busy desktop with software encoding, and almost none for a still one [estimate from upstream numbers]. Encoding, not relaying, limits how many workspaces a host carries.

**Life, updates and shared hardware.** Proposed defaults, all changeable by an administrator [estimate]:

| Topic | Default |
| --- | --- |
| Nobody watching | The stream stops at once, the workspace keeps running |
| Idle | Stop after 60 minutes without viewer or automation; warn first. The home folder stays. Rebroid counts viewers itself; Selkies' hook for the last disconnect is only a hint |
| Quota | Per user: 3 open workspaces, 4 cores, 8 GB. Per home folder: 20 GB, measured, since Docker volumes have no built-in limit on most drivers |
| Full host | Refuse to start and say what is missing. Never queue silently |
| GPU | Encoding may be shared by several containers; one passed to a VM serves nothing else. Cap encoder sessions per GPU, then use software |
| Bandwidth | 16 Mbit/s per stream at most. Optional limits per user and per host, enforced in the relay, off by default. Show relayed traffic |
| Pinning | Rebroid's release names the image digests. A scheduled job checks weekly for new ones and opens a pull request; tests decide. Security fixes go out as a patch release. **Someone must own this**, because a pinned image gets no fixes by itself |
| Update | On the next start, never while running. The old digest is kept for going back |
| Rollback | Back up the home folder before the first start on a newer image. An older browser or desktop may not read a newer profile |

**Automations.** ADR-0009 sends them through the VNC console player, which workspaces no longer use. Give workspaces the same lease the VM console has (screenshot, keys, text, pointer), implemented by the host stream process:

- Selkies offers `/api/screenshot` and a Computer Use API with its own token ([secure mode](https://github.com/selkies-project/selkies/blob/main/docs/secure-mode.md)). [src] Only the stream process may call them. The browser path stays blocked.
- While an automation holds the screen, viewers get the viewer role through the token table.
- Decode the pictures in a worker thread, because they come from an untrusted container.
- Quality and speed of this API are not tested. Prototype A includes it.

**Selkies features to use instead of building our own:** the audit webhook, one-direction clipboard, second screen, recording, Prometheus metrics and the hook after the last viewer leaves. Audit events come from inside the container, so a root user can suppress them: show them as information, not proof.

**Risks of Selkies.** About two people write nearly all of it, and the Rust version became stable only on 2026-12-04. On narrow links it used to keep a queue. The project compared it with its competitor voxl on 2026-11-28 ([#543](https://github.com/selkies-project/selkies/issues/543)), as age of the picture on screen:

| Link | voxl p50 | Selkies WebSocket p50 | Selkies WebRTC p50 |
| --- | --- | --- | --- |
| 5 Mbit/s, 60 ms | 62-70 ms | 77-94 ms | 74-81 ms |
| 10 Mbit/s, 40 ms | 59-60 ms | 67-76 ms | 66-68 ms |

On the noisiest 5 Mbit/s scene voxl's p90 was much worse: 486-559 ms against 143-147 ms for Selkies over WebSocket. A fix followed on 2026-12-18 and is in the pinned 2.3.1. At 5 Mbit/s it lowered p90 from 132 to 103 ms over WebSocket and from 183 to 92 ms over WebRTC. [claim] The issue is still open. A large download beside the stream still raises WebSocket p90 to almost 3 seconds. Nothing here was measured by us.

So keep Selkies behind an engine contract, `selkies | kasmvnc | vnc`, where each engine reports what it can do.

**Images with nothing inside.** The sidecar owns the display, sound and encoder. The app container gets the Wayland, X11 and sound sockets through a shared volume. [Wolf](https://github.com/games-on-whales/wolf) does this for games. Open questions:

- Xwayland lets only the same user id connect by default, so an app running as another user may be refused.
- X11 shared memory needs a shared IPC namespace.
- Sound works only if the image has a PulseAudio client.
- If the sidecar dies, the apps lose their display.
- Gamepads and webcams won't work.
- A command-line image has nothing to show and keeps the terminal.

**Kasm images.** Use port 6901, let the host stream process add the credential, and block the user-management API. Always set a memory limit: an open report shows the server growing to 4 GB within seconds ([#395](https://github.com/kasmtech/KasmVNC/issues/395)). Don't bundle, mirror or preset `kasmweb/*` images: Kasm's pages disagree on whether its EULA covers them.

## 6. Shared design, and what stays separate

### Transport

| | Local host | Through the agent |
| --- | --- | --- |
| VNC, RDP, Selkies, KasmVNC | browser → edge → orchestrator → host stream process or libvirt socket | browser → edge → orchestrator → agent connection → machine |
| Android, UDP reachable | browser ↔ UDP on the host | the same, directly to the remote host |
| Android, UDP blocked | WebSocket through the edge | WebSocket through the agent |

- These are TCP connections in a row, not TCP inside TCP. A lost packet delays what follows on that connection, and each hop can hide a queue.
- **Rule 1: no hop queues more than about a quarter second of picture.** The console pipe pauses only above 8 MiB (`console-pipe.ts`). At 10 Mbit/s that is 6.7 seconds of old picture. Limit by age instead: 100-250 ms at the measured rate, with a small minimum [estimate].
- **Rule 2: the sender learns what the viewer has shown.** Selkies does this itself. Android's WebSocket path does not: it looks only at its own socket, not at what nginx and the kernel hold.
- **Rule 3: encode beside the machine, never in the control plane.**
- WebTransport is not an option for now. nginx, Traefik and HAProxy don't proxy it, and Firefox turns HTTP/3 off when a private root certificate is installed. Mozilla says this is [by design](https://bugzilla.mozilla.org/show_bug.cgi?id=1985341), so it won't change, and private certificates are common in self-hosted setups.
- TURN next to the control plane comes later, for Android quality over the internet. The WebSocket fallback comes first.

### Session

Today a console session is bound to `{hostId, uuid, runId}` and to `openVnc`. Make it:

```text
{ id, target: { kind, ref, run }, protocol, capabilities, rights, expiry }
/console/sessions/<id>/<channel>
```

- Each kind gives a resolver: may this user see it, which run is it, open a stream. A container's run is its id plus its start time.
- Kept from the VM console: single-use mint, authorization before the upgrade, a recheck while open, revocation, limits per machine and user, and the audit entry.
- One adapter per protocol handles who speaks first, view-only and key release:
  - VNC: Rebroid filters messages, as today.
  - Selkies: a viewer token, added by the host stream process.
  - RDP: Rebroid opens TLS to the guest, passes its certificate to IronRDP (the RDCleanPath message) and then copies bytes. Remember the certificate on first use. The first version is full control only. View-only would mean parsing RDP input in the relay.

### Player

One shared frame: toolbar, states, reconnect, statistics, quality, fullscreen, mini player. One screen component per protocol, loaded on demand: noVNC, Selkies, IronRDP, Kasm. Each reports what it supports, and the toolbar shows only that.

**One reconnect rule for all:** retry with growing pauses up to a few seconds and without an end, at once when the network returns or the tab becomes visible, with a new session when the run id changed. Stop only when access was refused or the machine is off.

**Several monitors.** Android has one screen here. Selkies has a second screen, off in the first version. For VMs, VNC shows one screen; RDP could carry more, but IronRDP's web client is not checked for it. The session and player allow several screens from the start (a screen number per channel), and the UI offers one.

**Accessibility.** A video or canvas gives a screen reader nothing, and Rebroid can't fix that. It can do this:

- the toolbar and every panel work by keyboard and have names;
- one documented key combination releases captured input and moves focus to the toolbar, so nobody is trapped;
- connection states are announced as text, and reduced motion is respected;
- the terminal, or SSH and RDP with the user's own client, is offered as the way that works with assistive tools.

### What stays separate

- **Android's media path** (scrcpy, Go bridge, WebRTC, recovery). Share the frame, status codes, reconnect rule, session renewal and metric names, not the transport.
- **Never feed VNC, SPICE or RDP into the Go bridge.** It packs H.264 that is already encoded; it never encodes. Reuse it only for a source that emits H.264 without B-frames and with a key frame at least every 1.5 seconds.
- **Automations stay on VNC** for VMs. It shows the physical screen and needs no login.

## 7. Android: findings to fix

The design is sound and nothing needs an upgrade. Keep: H.264 forwarded without re-encoding, one UDP port, short bounded queues, separate channels for moves and presses, one clock for sound and picture. All points come from reading the code.

| # | Problem | Effect | Fix |
| --- | --- | --- | --- |
| 1 | WebRTC switches to WebSocket only when the server says the feature is off (`webrtc-negotiation.ts`, `webrtc-stream.ts`). `docs/deployment.md` promises a fallback | With UDP blocked: "Connecting" for up to 3 minutes, then an error | Switch after one or two failed connects or a profile mismatch, remember it per host, show it in the status |
| 2 | A session ends one hour after it was created, also while in use (`display-session-store.ts`, `extend`) | A visible reconnect every hour. A second (virtual) display is expected to disappear | Recheck access on the live session and let active streams renew. Until then, `DISPLAY_SESSION_MAX_LIFETIME_SECONDS` raises the limit to at most 7 days |
| 3 | Fixed bitrate, 16 Mbit/s by default. The bridge receives congestion feedback and ignores it | A slow link freezes repeatedly instead of getting softer | Step down between presets on lasting loss, recover slowly, tell the user. scrcpy 5.1 [can't change bitrate live](https://github.com/Genymobile/scrcpy/blob/v5.1/server/src/main/java/com/genymobile/scrcpy/control/ControlMessage.java), so each step restarts the capture |
| 4 | A second browser with another bitrate or sound setting gets 409 `display_profile_in_use` (`scrcpy.service.ts`) | A phone beside a laptop shows "Connecting" without a reason | The later viewer joins the running stream and is told. Take sound out of the key |
| 5 | WebRTC gives up after three retries; WebSocket never does | A short Wi-Fi outage ends in an error screen | The shared reconnect rule |
| 6 | One viewer's packet loss, or a viewer joining, restarts the encoder for all | A flicker for everyone | With several viewers, wait for the next one-second key frame first |
| 7 | The WebSocket path can't see its real queue (`display.gateway.ts`) | Seconds of delay on a slow link | Viewer reports the last frame shown; skip to a key frame when it is too old. Do this with item 1 |
| 8 | Firefox gets MSE on the WebSocket path by its browser name (`display-stream.ts`). Desktop Firefox has had WebCodecs since 130 | More delay in the browser the user tests in | Detect `VideoDecoder`. Keep MSE for Firefox on Android |
| 9 | The presets "low latency" and "high quality" are identical (`viewer-settings.ts`) | A choice that does nothing | Give them different values (section 9) |
| 10 | The display sidecar has no memory, CPU or process limit in `compose.yaml` | One bad session can starve the host | Set limits. Export loss, reset and fallback counts |
| 11 | The orchestrator joins every device network, and forwarding is not turned off (section 3) | Possibly a path between isolated devices. Untested | Turn forwarding off for `rebroid` and `display-sidecar`, and add a test |

Leave the one-second key frame interval alone. The recovery timers depend on it.

## 8. VM console: findings to fix, and how to test it

The security part is good: sessions are single use, the run is checked after the socket opens, the VNC password stays on the server, and lost rights apply at once.

**Fix first, because sessions break:**

| # | Problem | Fix |
| --- | --- | --- |
| 1 | When the web app is unreachable, the recheck counts it as "access withdrawn" and closes the console, without a Reconnect button (`console-session-monitor.ts`, `console-session.ts`). A web restart can close every console | Tell "refused" from "unreachable". Allow a bounded grace time for the second |
| 2 | "Reboot" is offered to apply console setup (`vm-console.tsx`). A guest reboot keeps the same QEMU process, so new devices don't appear | Offer shut down and start |
| 3 | No automatic reconnect except after a machine stop, and that one can be missed (`console-player.tsx`) | The shared reconnect rule, keyed on the run id |
| 4 | A ping waits behind up to 8 MiB of picture. Slow links are closed as dead | Any traffic counts as alive. Lower the queue (section 6) |
| 5 | Keys can stay pressed when an automation takes control | The pipe tracks pressed keys and buttons, and releases them |
| 6 | A refused connection looks like a network fault | Give it its own reason. Needed before automatic reconnect, or it loops |
| 7 | A console closes after 60 minutes without input, even while someone watches, and after 8 hours in any case (`VM_CONSOLE_IDLE_MINUTES`, `VM_CONSOLE_MAX_HOURS`) | Access is already rechecked every 10 seconds, so let active consoles renew. Watching a visible page counts as activity. Keep both settings as an administrator's hard limit, off by default. Until then, raise them |

**Then what users notice:**

- The on-screen keyboard sends characters without Shift, so `Pass!` is expected to arrive as `pass1`. Use the existing `planText` from `packages/rfb`.
- One explicit clipboard panel in every browser instead of noVNC's automatic one. Update its state while the console is open.
- Panels must be visible in fullscreen.
- Warn when the pointer is relative only.

**Speed, worth one prototype:** send the next update request from the machine's side while the outgoing queue is low. Then the frame rate no longer depends on the round trip. A harmless extra message can also stop QEMU's idle slowdown, because any client message numbered above 3 resets it [src]. Whether both work together is unproven. Don't invest beyond this.

**Also:** a serial console for headless Linux and as a second recovery path. Sound is possible on the server side (QEMU can send it) but noVNC can't play it. Leave it to RDP.

### How to test it

1. **Now, by hand.** Use the test stack. `pnpm dev` refuses consoles.
   ```bash
   docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml -f deploy/compose.test-libvirt.yaml up -d --build
   ```
   Open `https://localhost:3001` in Firefox.
2. **Make `pnpm dev` usable.** Put the edge in front of it. Don't relax the Origin check.
3. **CI without a browser.** Run the real session service, pipe and monitor against the QEMU container the console job already starts. Mint, connect, type, compare the screen. No KVM needed.
4. **CI with browsers.** Playwright in Firefox and Chromium against the same container: open, type, resize, restart web, restart the orchestrator, kill QEMU, stop and start the VM, slow the link. No workflow runs Playwright today.
5. **By hand on a Linux KVM host:** Windows, desktop guests, SELinux, real speed. CI can't replace this: GitHub calls nested virtualization [unsupported](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners).
6. **Two VNC servers.** From libvirt 12.5, VNC can move to a new `qemu-vnc` process when the VM also has a D-Bus display. Test both.

## 9. Quality settings users get

The same four names for every kind, stored per user and per machine, plus Custom. Values are starting points to tune by measurement [estimate].

| Setting | Android | Workspace (Selkies) | VM over RDP | VM over VNC |
| --- | --- | --- | --- | --- |
| **Low latency** | 8 Mbit/s, smallest buffer | 60 fps, 8 Mbit/s | H.264 on, 60 fps where the guest allows it | no effect |
| **Sharp** | 16 Mbit/s | 30 fps, constant quality with a cap where the encoder supports it, else 16 Mbit/s; exact picture when still | AVC 4:4:4 if both sides have it | no effect |
| **Balanced** | 3 Mbit/s | 30 fps, 4 Mbit/s | server's choice | no effect |
| **Save data** | 1.5 Mbit/s | 15 fps, 1.5 Mbit/s | lower resolution, no sound | no effect |

- **Custom:** bitrate, frame rate (not on Android, which is fixed at 60), resolution or scaling, sound, codec.
- **VNC shows no quality choice,** because QEMU ignores the client's quality level unless its lossy mode is on, and libvirt can't turn that on. Its lossless compression level does work; raise it for relayed consoles without asking the user.
- **Always visible to the user:** the path in use (direct, relayed, fallback), codec, frame rate, delay, bitrate, dropped frames.
- **Administrators set** the default and the highest bitrate, and whether sound, clipboard in each direction, files and sharing are allowed.
- **Automatic adjustment is on by default, and Rebroid sets the mode itself.** The linuxserver.io image starts in constant-quality mode (`crf,cbr`, [Dockerfile](https://github.com/linuxserver/docker-baseimage-selkies/blob/master/Dockerfile)). There, only x264, libvpx, SVT-AV1 and NVENC follow the link's speed. VA-API, x265, OpenH264 and kvazaar don't ([settings](https://github.com/selkies-project/selkies/blob/main/docs/settings.md)), so an Intel or AMD GPU host would get no adjustment. Use constant bitrate everywhere, and constant quality only for Sharp on the first group. [src]
- Android gets steps (section 7).

## 10. Targets, and how they are measured

These are proposals to confirm by measurement, not promises. "Delay" means input to visible change: an automated tap or key flips a marker, and the page reads it in `requestVideoFrameCallback` or from the canvas. It leaves out the monitor's own delay.

| Case | Delay p50 / p95 | Also |
| --- | --- | --- |
| Android, LAN, WebRTC, 60 fps | 60 / 100 ms | under 1 % frames dropped |
| Android, 60 ms round trip, WebRTC | 120 / 180 ms | no freeze over 500 ms at 1 % loss |
| Workspace, LAN | 60 / 100 ms | 60 fps in motion, almost no traffic when still |
| Workspace, 10 Mbit/s, 40 ms | 100 / 150 ms | picture age p50 / p90 at most 75 / 105 ms |
| Workspace, 5 Mbit/s, 60 ms | 120 / 180 ms | picture age p50 / p90 at most 85 / 115 ms; sound without gaps over 200 ms |
| VM over RDP, LAN | 80 / 150 ms | at least 20 fps at 1080p scrolling, in Firefox |
| VM over VNC, LAN | 80 / 150 ms | usable for install and repair. No target over the internet |

- **Two different numbers for workspaces.** "Picture age" is what Selkies' project measures: it leaves out the way of the input to the machine and the app's reaction. Our delay includes both, about 45 ms more at a 60 ms round trip [estimate]. Record both, so results can be compared with upstream. The limits sit just above upstream's fixed version and well below its old queue (130-136 ms p50 picture age).
- **The RDP number is modest on purpose.** IronRDP's author [measured](https://github.com/Devolutions/IronRDP/pull/2551) 20 fps scrolling and 27 fps in animation at 1080p, in Chrome on macOS. [claim]

| Stability | Target |
| --- | --- |
| Reconnect after the network returns | picture back within 3 s, no click |
| Web app restarts for 30 s | no stream closes |
| Orchestrator restarts | picture back within 10 s of it being ready |
| 8 hours open, half idle | no frozen picture, memory growth under 10 % after the first hour |
| 64 streams at once | event-loop delay p99 under 20 ms. The VM console allows 64 in total and 4 per user by default, so raise both for this test |
| UDP blocked | Android picture within 10 s over the fallback |
| Access revoked | stream closed within 15 s |

- **Every pull request that touches streaming:** open, type, resize and reconnect in Firefox and Chromium. Fail on a wrong state, not on speed: shared CI machines are too noisy for strict limits.
- **Nightly:** the same with `tc netem` at 20, 60 and 120 ms, 0, 1 and 3 % loss, and a drop from 20 to 3 Mbit/s. Keep the numbers and compare with the last weeks. Add a one-hour soak and the 64-stream load test.
- **Before a release, by hand:** Firefox, Chrome, Safari and a phone, locally and through an agent, plus the 8-hour soak. Film the screen and a clock at 240 fps once to calibrate the automatic number.
- **In production:** the player reports frame age, decode time, freezes, reconnects and path. The orchestrator exports them to `/metrics` per kind and path, without content or user names.

## 11. What the agent's stream channel must support

Exact list. Items marked **now** touch part one of the [agent spec](host-agent-spec.md), which is being built. The rest can follow, because a missing operation answers 404.

1. **Now: separate transfers from interactive streams.** The spec puts consoles and uploads on one `rebroid-agent-streams` connection. One lost packet, or an upload filling the queue, then stalls every console. Add a third connection type for bulk data.
2. **Now: a flow-control window per connection type.** 1 MiB per stream is right for transfers. For interactive streams it can hide 0.8 s of picture at 10 Mbit/s. Start at 512 KiB, about 8 MB/s at 60 ms, and tune it.
3. **Now: don't assume calls and streams end in the same process.** The relay may move out later (section 3).
4. **One connection per video session** (Selkies, RDP, relayed Android), opened by the agent when asked through a call. VNC, serial and terminals may share one.
5. **Named openers only, never a free address, port or path:**
   - `console.openVnc(vm, run)` exists; `console.openSerial(vm, run)`;
   - `guest.openRdp(vm, run)`, where the agent finds the guest's address itself;
   - `workspace.openStream(container, startedAt, endpoint)`, with the endpoint from a fixed list (data socket, upload, download) and the port from the workspace's stored spec;
   - `android.openMedia(session)` for the relayed fallback.
6. **Plain bytes both ways.** Either side may speak first. Early bytes are kept, up to 64 KiB. Half-close and reset are passed on. For Selkies, the bytes are the WebSocket frames themselves: the stream process does the handshake with the container and agrees no extensions, so nobody has to unpack them [estimate].
7. **Backpressure to the source.** The agent stops reading when the window is full and adds no queue of its own above 64 KiB.
8. **Revocation closes both ends within a second.** A lost connection ends the stream. There is no resume; the player reconnects.
9. **A separate stream limit** from the 64 calls, and a distinct "busy" answer. An optional bandwidth limit per stream and per host.
10. **Counters per stream:** bytes, time paused, round trip of the connection.
11. **WebRTC signalling as calls,** with the address and UDP port the host advertises. Media goes directly to the unprivileged media process.
12. **The untrusted side stays in the unprivileged process.** On the agent too, only the host stream process touches workspace networks: endpoint list, session token, forwarding off. The privileged agent process passes bytes and never parses them.
13. **Workspace automation as calls:** `workspace.screenshot` and `workspace.input`, bound to container and start time, with a size limit on the answer.

Prove it with `tc netem` at 60 ms and 1 % loss: a console stays usable during a 10 GB upload.

## 12. Gaps the request left out, most important first

1. **Isolation of workspace pages** from Rebroid's origin (section 5).
2. **What a container may do, and whether it can reach others:** root, capabilities, the LAN, other workspaces through the stream process, the shared kernel (sections 3 and 5).
3. **Trusted HTTPS.** Browsers give WebCodecs, the full clipboard and the microphone only to secure pages. Self-signed certificates cause trouble on phones and with a second origin.
4. **Behaviour on bad networks:** rate control, fallback order, telling the user which path is active.
5. **Time limits.** Android sessions end after one hour, VM consoles after 60 idle minutes or 8 hours.
6. **Capacity and quotas.** How many software-encoded desktops a host accepts, what happens at the limit, and stopping the encoder when nobody watches.
7. **Life of a workspace:** after disconnect, idle stop, home folder, backup, image update and the way back.
8. **Image supply:** who raises the pinned versions and how often, architecture, gigabyte pulls on remote hosts, licences of the images and encoders.
9. **Guest passwords for RDP.** Typed each time (ADR-0007) or created and sealed by Rebroid.
10. **RDP is a login, VNC is the physical screen.** On client Windows an RDP session is expected to lock the console that automations use. Test this.
11. **A network path to the guest.** RDP needs an address the host can reach. Isolated and bridged networks and guest firewalls break it.
12. **Automations for workspaces,** which can't use the VNC path (section 5).
13. **Sharing:** who is watching, view-only, handing over control, two browsers with different settings.
14. **Data rules:** clipboard per direction, upload, download, printing, recording, and which of these a root user can get around.
15. **Keyboards:** AltGr and national layouts, input methods, shortcuts like Ctrl+W, phones. This is the area with the most open issues in every project we read.
16. **Accessibility:** a stream gives a screen reader nothing (section 6).
17. **Sound, microphone, webcam** per kind.
18. **GPU sharing** between Android, workspaces and passthrough. A passed-through GPU serves one VM and nothing else.
19. **Bandwidth.** A relayed stream crosses the control host twice, in and out. Limits per user and host are missing.
20. **Updates of guest software.** xrdp and Sunshine both had serious holes in 2026. What Rebroid installs, Rebroid must keep current.
21. **Several monitors** (section 6).
22. **Firefox limits:** no WebCodecs on Android, no HEVC over WebRTC, prompts for the clipboard.
23. **VM-only and workspace-only installs** as tested setups.

## 13. Phased plan

Each phase leaves the app working. Nothing after phase 1 is committed until its gate has passed.

**Phase 0. Fix and measure what exists.** Android items 1, 2, 4, 5, 8, 9, 10 and 11. VM console items 1 to 7. The edge in front of `pnpm dev`, the CI tests, the statistics and the delay probe. Agent items marked "now".

**Phase 1. Prototypes.** Throwaway code, on a Linux host.

| Prototype | Pass | If it fails |
| --- | --- | --- |
| A. One linuxserver.io image through edge, orchestrator and agent; Rebroid's pinned client on one second origin | Firefox, Chromium and Safari: picture, sound, clipboard, upload, reconnect. A script on the second origin can't use Rebroid's API. The 5 and 10 Mbit/s targets met. 8-hour soak. Screenshot and input for automations. Runs with the section 5 restrictions | The second origin fails: one origin per workspace. Delay fails: test voxl and KasmVNC |
| B. IronRDP (npm 0.9.0 has H.264, off by default through `gfxH264`; newer code only for later fixes) against Windows 11 Pro, Windows Server 2025, xrdp 0.10.7, GNOME 50 headless | Firefox reaches at least 20 fps at 1080p scrolling and 80 % of Chrome's rate on the same host. No frozen picture in 30 minutes, also with a busy page. AltGr and sound work. [#2704](https://github.com/Devolutions/IronRDP/issues/2704) is fixed, or Rebroid asks for a fresh picture itself: today the client can wait forever for a key frame it never requests | H.264 off in Firefox, then FreeRDP's browser build, Guacamole last |
| C. 16, 32 and 64 streams through the orchestrator on real hardware | Event-loop delay p99 under 20 ms | Move the relay to its own process before phase 3 |
| D. Sidecar compositor with a Wayland app, an X11-only app and an app under another user id | All three show, sound works where the image supports it, the sidecar's restart is handled | Offer only images with a stream server inside |
| E. Update requests sent from the host for VNC | Clearly more frames at 60 ms, no growing queue | Leave VNC as it is |

**Phase 2. Foundation.** Neutral session and player frame, kind label, container spec, networking-owned policy targets, profile definitions, optional display sidecar. No new feature. Amend ADR-0003, 0007, 0009 and 0010.

**Phase 3. Docker workspaces.** Host stream process, the flag, a few curated images, limits, home volumes, isolated networks. Needs A and C, and an isolation gate: the section 5 restrictions are on, and tests show that a root workspace can't reach another workspace, the LAN, the stream process's socket or Rebroid's API. Then automations, custom images and the KasmVNC engine.

**Phase 4. RDP for VMs.** The RDCleanPath relay, one-click setup for Windows and Linux, stall detection with the console as fallback. Needs B.

**Phase 5. Remote hosts.** The same through the agent, with one connection per video session. RDP can come first; workspaces need Docker on remote hosts, which part one of the agent leaves out.

**Phase 6. Optional.** Unmodified images (needs D), Android bitrate steps, TURN, low latency for GPU VMs, a better VM console without guest software.

## 14. Rejected or postponed

| Option | Reason |
| --- | --- |
| SPICE as the VM path | Section 1. Leave SPICE devices of imported VMs alone, and explain on RHEL hosts why such VMs won't start |
| KasmVNC as the main engine | [1.5.0](https://github.com/kasmtech/KasmVNC/releases/tag/v1.5.0) closed much of the picture gap with H.264, H.265 and AV1 and GPU encoding. Still no sound of its own, two open memory reports, best only in Chromium, own protocol |
| Running Kasm Workspaces beside Rebroid | A second platform with its own users (ADR-0009) |
| [SealSkin](https://github.com/selkies-project/sealskin) as the workspace part | The nearest finished product: one Selkies container per session, home folders, OIDC and SAML, limits, GPU slots, VPN exits, sharing, several servers. Rejected because it is a second platform with its own users, permissions, engine access and hosts, and it knows nothing of Rebroid's devices, VMs, ledger, automations and agent. It is also before 1.0, by the same two main authors as Selkies. **Use it as the reference** for tokens and network isolation. If workspaces were the only goal, installing it would be the better answer |
| Neko | WebRTC only, so it needs TURN or a TCP port through the agent. X11 only |
| Xpra | One maintainer, GPL-2.0, no microphone in the browser client |
| Wolf with a Moonlight web client | A second server with its own pairing. Proof that sidecars work |
| voxl | Lowest median delay, but worse outliers on noisy content (section 5). Six months old, X11 only, no GPU encoding. Watch it |
| Guacamole | Decodes and re-encodes for each viewer on the server. Last fallback for RDP |
| Devolutions Gateway | Another service with its own tokens. The message Rebroid needs is small |
| Sunshine for every VM | Needs an encoder, a display and guest software. Only for VMs with a GPU |
| Apollo, RustDesk, Parsec, Looking Glass | No commits in six months; web client is paid; proprietary; no browser client |
| `qemu-rdp` and other tools on QEMU's D-Bus display | **Postponed.** They could give a video stream with nothing in the guest. `qemu-rdp` has no H.264 yet; the others are weeks old with one author each. Their GPU mode also blocks VNC on the same VM. Look again in six months, including Selkies' open [QEMU bridge](https://github.com/selkies-project/selkies/pull/753), which could give VMs and containers one player |
| Our own desktop encoder, GStreamer, libwebrtc | Large code for what Selkies already does |
| WebTransport | Proxies don't pass it (section 6) |
| Splitting the orchestrator by capability | Section 3 |

### Project health

Commits are since 2026-06-22. "Open" is issues plus pull requests on 2026-12-21 or 22. Counts come from GitHub, some from shallow clones, and include bots.

| Project | Latest release | Commits | Maintainers | Licence | Open | Issues that matter | Browsers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [Selkies](https://github.com/selkies-project/selkies) | 2.3.1, 2026-12-19 | about 4,000 | Two people write most | MPL-2.0; standard builds include GPL encoders | 32 | #543 queue on narrow links, #807 stutter on KDE, #793 input methods | Chromium, Firefox, Safari [claim] |
| [SealSkin](https://github.com/selkies-project/sealskin) (reference only) | 0.5.3, 2026-12-02 | 695 | Two people write most | MPL-2.0 | 3 | none reviewed | as Selkies; not verified |
| [linuxserver.io base image](https://github.com/linuxserver/docker-baseimage-selkies) | rolling | 67 | LinuxServer team | GPL-3.0 | 3 | none reviewed | as Selkies |
| [KasmVNC](https://github.com/kasmtech/KasmVNC) | 1.5.2, 2026-10-24 | about 470 | Kasm staff | GPL-2.0 | 135 | #395 and #383 memory, #391 crash | Best in Chromium; Safari not supported directly |
| [IronRDP](https://github.com/Devolutions/IronRDP) | npm rdp 0.9.0, 2026-12-08 | 1,145 | Devolutions staff | MIT or Apache-2.0 | 106 | #2704 frozen picture, #790 work on the main thread | H.264 not tested upstream in Firefox and Safari |
| [xrdp](https://github.com/neutrinolabs/xrdp) | 0.10.7, 2026-12-04 | 204 | not counted | Apache-2.0 | 325 | keep on 0.10.7 for security | server only |
| [GNOME Remote Desktop](https://gitlab.gnome.org/GNOME/gnome-remote-desktop) | 51.1, 2026-11-24 | active, not counted | GNOME | GPL-2.0+ | not verified | #369 AltGr, #397 credentials lost in scripts | server only |
| [noVNC](https://github.com/novnc/noVNC) | 1.7.0, 2026-04-28 | 13 | Three, at Cendio | MPL-2.0 | 126 | #2115 stuck Alt in Firefox, #1952 sound | All |
| [QEMU](https://www.qemu.org/download/) VNC | 11.2.0, 2026-12-16 | 83 in `ui/` | Marc-André Lureau | GPL-2.0 | not counted | #4918 (D-Bus GPU mode only) | server only |
| [spice-html5](https://gitlab.freedesktop.org/spice/spice-html5) | 0.3.0, 2020-09 | 53 | One person, mostly | LGPL-3.0 | not verified | newer codecs not merged | not verified |
| [scrcpy](https://github.com/Genymobile/scrcpy) | 5.1, 2026-12-11 | about 150 by its author | One person | Apache-2.0 | 2,983 | no live bitrate | not a browser project |
| [Pion WebRTC](https://github.com/pion/webrtc) | 4.2.30, 2026-12-13 | 166 | Several | MIT | 75 | version 5 is a release candidate; stay on 4 | All |
| [moonlight-web-stream](https://github.com/MrCreativ3001/moonlight-web-stream) | 3.1.0, 2026-12-16 | 285 | One | GPL-3.0 | 32 | #211 AltGr, #202 NAT address, #169 no rate control | WebRTC or WebCodecs browsers |
| [Sunshine](https://github.com/LizardByte/Sunshine) | 2026.914, 2026-09-15 | 634 | One main | GPL-3.0 | 215 | six serious advisories in 2026 | none by itself |
| [voxl](https://github.com/tembo/voxl) | 0.4.1, 2026-12-02 | 117, repo since 2026-06 | One main | MIT, binaries GPL | 49 | X11 only | Chrome 94, Firefox 130, Safari 16.4 [claim] |

## 15. Decisions

The open ones carry the answer we recommend.

1. **VNC instead of SPICE** as the VM console and recovery path. *Decided on 2026-12-22: VNC.*
2. **Selkies with linuxserver.io images** as the default instead of Kasm's. *Decided on 2026-12-22: yes. Let administrators enter `kasmweb/*` images, and don't bundle any without Kasm's written answer on the licence.*
3. **A second origin for workspaces.** *Decided on 2026-12-22: yes, a second port by default and a host name as an option. Ask for wildcard DNS only if the second origin fails.*
4. **What happens on disconnect,** and one home folder per workspace or per user? *Recommended: keep running, stop after 60 idle minutes, one home folder per workspace.*
5. **Custom images, `sudo` and the LAN:** who may use them? *Recommended: administrators only, all three off by default. Untrusted software goes into a VM; no gVisor for now.*
6. **Guest passwords** for one-click RDP, which changes ADR-0007. *Decided on 2026-12-22: yes, a separate guest account with a sealed random password, only for VMs Rebroid sets up. Otherwise ask each time.*
7. **Automations or RDP first** on client Windows, if one locks out the other? *Recommended: automations. Opening RDP then asks first.*
8. **The name in the UI:** "Docker", "Containers" or "Workspaces"? The glossary avoids "workspace" as the umbrella word. *Recommended: "Containers" for the profile and the kind, "container workspace" in code and documents.*
9. **Which hardware is the reference** for the targets, and is there a GPU host for tests? *Recommended: one ordinary Linux KVM host without a GPU as the reference, and one Intel or AMD GPU host, because rate control differs there.*
10. **Low latency for GPU VMs:** in scope at all? It brings GPL software and guest updates. *Recommended: not now. Decide after phase 4.*
11. **Who owns image and version updates?** *Recommended: a weekly automatic pull request, and one named person who releases security fixes.*

### Not verified

- Selkies through Rebroid's edge and agent, and its pinned client on a second origin: clipboard, microphone and fullscreen in a frame from another origin, above all in Firefox and Safari. That a sandboxed frame fails is read from source and web rules, not tried.
- Selkies 2.3.1 next to voxl. The comparison is from before the December fix, and all numbers are the project's own.
- Workspaces with the section 5 restrictions: capabilities, `no-new-privileges`, a browser's own sandbox, gVisor.
- Whether a device or a workspace can route through a container that joins several networks.
- Selkies' screenshot and Computer Use APIs, and its Unix socket on a shared volume.
- Several monitors in IronRDP's web client.
- Any picture or delay in Firefox or Safari for Selkies, KasmVNC or IronRDP with H.264. Support comes from project pages, not our tests.
- The sidecar for unmodified images: user ids, shared memory, sound, restart.
- IronRDP's web client against GNOME headless and against xrdp with H.264.
- Whether an RDP session on client Windows locks the VNC console and Sunshine.
- Host-side update requests for VNC, and stopping QEMU's idle slowdown with an extra message.
- The Android and VM findings. They were read in the code, not reproduced.
- CPU of the relay with more than one stream, and all thresholds and targets in sections 3, 6, 9 and 10.
- Whether Kasm's EULA covers its images, and any duty from H.264 patents.
- Workspaces on rootless Docker.
- This document is not legal advice on any licence.
