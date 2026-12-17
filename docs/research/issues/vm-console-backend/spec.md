# Virtual machines: console backend (VNC baseline)

Status: ready-for-agent

Parent: [Virtual machines through libvirt](../virtual-machines/spec.md), phase 3 (console), plus the shared pieces phase 4 (automations) reuses. Builds on the [orchestrator foundation](../vm-backend-foundation/spec.md) (on `feat/vm-foundation`) and the [libvirt RPC client package](../libvirt-rpc/spec.md).

Decisions:
- [ADR-0003](../../../adr/0003-orchestrator-modules-for-virtual-machines.md): the `libvirt` adapter and the `virtual-machines` domain.
- [ADR-0004](../../../adr/0004-vm-inventory-read-live-from-libvirt.md): edits read the live XML, change only what they own and define it back.
- [ADR-0005](../../../adr/0005-libvirt-hosts.md) and [ADR-0006](../../../adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md): hosts, SSH keys, the suggested `authorized_keys` line.
- [ADR-0007](../../../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md): VNC is the always-available console; SPICE and RDP come later on the same session model. Two of its statements are corrected here (see Further Notes).

Research: [vm-console.md](../../vm-console.md) and the answer to [spike 02](../virtual-machines/issues/02-console-path.md).

Vocabulary: [GLOSSARY.md](../../../../GLOSSARY.md). This spec uses two new terms, drafted for the glossary in Further Notes: **Console** and **Console session**.

## Problem Statement

Users can list, start and stop their **Virtual machines** once the foundation lands, but they can't see or touch a VM's screen. Without a console:
- nobody can install an operating system;
- nobody can get through boot menus, firmware screens or a guest that lost its network;
- nobody can use a VM that has no remote desktop set up in the guest.

ADR-0007 decides the approach: QEMU's VNC server on a Unix socket, piped over a WebSocket by the orchestrator, with noVNC in the browser. Several things are still open:
- which module owns console sessions;
- what Rebroid writes into each VM's graphics XML, and how it does that without clobbering the rest;
- how the orchestrator reaches the socket on the local host and on SSH hosts;
- what the pipe enforces;
- how a console grant is minted, admitted, rechecked and revoked.

Phase 4 automations will also drive VMs through VNC: screenshots, keys, pointer, clipboard and text. They need an RFB client that shares the VM's VNC server with people watching it. If each phase builds its own connection handling, the two will fight over resolution and input, and every revocation rule will exist twice.

Some facts the research relied on turned out wrong when checked against the sources:
- libvirt puts a generated VNC socket under `/var/lib/libvirt/qemu`, not under the run directory the orchestrator mounts.
- The proposed `authorized_keys` line, `permitopen="none"`, is rejected by OpenSSH in that file. Any `permitopen` entry also blocks Unix-socket channels.

This spec covers the backend only: the orchestrator, the internal web endpoints the orchestrator calls, the edge route and a protocol package. The browser viewer, BFF routes and pages come in the frontend spec.

## Solution

A **console** subdomain in the `virtual-machines` module, a console transport in the `libvirt` adapter behind a port, and a new protocol package, `packages/rfb`.

1. **Graphics setup.** An idempotent operation makes a VM console-ready. It reads the inactive XML with secrets, then makes sure the VM has:
   - a VNC graphics device listening on a Unix socket, `force-shared`;
   - a USB tablet, for an absolute pointer;
   - a `qemu-vdagent` clipboard channel where the host supports one and no SPICE agent channel uses the port.

   It changes nothing else and defines the result back. A running VM gets it at its next start, and the machine detail says so.
2. **Reaching the socket.**
   - **Local host:** the socket path from the live XML, opened through a read-only mount of libvirt's QEMU state directory.
   - **SSH hosts:** a `direct-streamlocal` channel on one shared SSH session per host. `packages/libvirt-rpc` opens that session with the same key, pin and timeouts it uses for libvirt.
3. **Console sessions.**
   - **Mint.** The web BFF mints a short-lived, single-use console session through the orchestrator. The session is bound to the viewing user, the scope, the host, the UUID, the domain's run identity and a capability set: `view`, plus optionally `control` and `clipboard`.
   - **Admit.** The browser connects at `wss://<edge>/console/vm/sessions/<id>`. The orchestrator admits the WebSocket only after web confirms the browser's session cookie, through a new internal route modelled on the Docker terminal's.
   - **Recheck.** Web rechecks the account every 10 s. The orchestrator closes the socket on revocation, a stop, an owner change, a lost host or the feature turning off.
4. **The pipe.**
   - **Handshake.** The orchestrator does the RFB handshake on both sides. It always sets the shared flag, and answers any VNC password itself.
   - **Filtering.** It parses client messages and drops what the session's capabilities don't allow: input without `control`, clipboard without `clipboard`, resize without `control` or while an automation holds the resolution.
   - **Limits.** It applies backpressure, size limits, an idle timeout and per-VM, per-user and global session limits.
5. **The automation console** (shared infrastructure for phase 4). One shared RFB connection per VM, leased through a contract in `virtual-machines/contracts`. It offers:
   - screenshots;
   - scancode keys;
   - an absolute pointer;
   - a fixed resolution through `SetDesktopSize`, with a scaling fallback;
   - text typed from a per-VM keyboard layout table, falling back to a clipboard paste;
   - clipboard read and write, offered only while the guest's agent is connected.

   Human viewers keep watching while it runs.
6. **Reporting.** Console opens go to the activity log. Every open and close goes to the orchestrator log with its outcome. Metrics, a per-host console line in health, and a closed set of error kinds, close reasons and HTTP errors complete it.

Nothing changes for operators until the frontend spec ships the viewer, apart from:
- the new read-only mount for the local host;
- the changed `authorized_keys` suggestion for SSH hosts.

## User Stories

### Users: opening a console

1. As a user with VM permissions, I want to open the console of a running VM I own in the browser, so that I can see and use its screen without other software.
2. As a user, I want the console to work from the first boot screen, before any guest software runs, so that I can install an operating system.
3. As a user, I want the console of a paused VM to open and show its last frame, so that I can see what it was doing when it paused.
4. As a user, I want the console to keep working through a guest reboot and a reset, so that I can watch the boot after a restart.
5. As a user, I want the console to close with a clear reason when the VM shuts off, so that I know it ended because the VM stopped and not because of an error.
6. As a user, I want opening a console of a shut-off VM refused with a clear conflict, so that I start it first.
7. As a user, I want a VM made outside Rebroid without a socket console to say that it needs console setup, and whether that takes effect now or after a restart, so that I know what to do.
8. As a user, I want to set up the console on my VM with one action that changes only what the console needs, so that what I or virt-manager configured stays as it was.
9. As a user, I want console setup on a running VM to tell me it applies at the next start, so that I'm not surprised the console isn't there yet.
10. As a user, I want my keyboard to type into the guest by physical key position, with the guest's own layout applied, so that every key, including Ctrl, Alt and function keys, behaves like a real keyboard.
11. As a user, I want an absolute pointer that lines up with my mouse, so that clicks land where I point.
12. As a user, I want to copy and paste text between my browser and the guest when the guest runs its SPICE agent and the host supports it, so that I don't retype long strings.
13. As a user, I want the console to tell me when the clipboard isn't available and why: no agent connected, the VM lacks the channel, or the host is too old. Then I know whether I can fix it.
14. As a user, I want to resize the guest's display to fit my browser where the guest supports it, and scaling otherwise, so that the console fits my screen.
15. As a user, I want several of my browser tabs, or another user with access, to watch the same console at once without disconnecting each other, so that sharing a screen just works.
16. As a user, I want a console I leave idle for a long time closed, so that forgotten tabs don't hold connections forever.
17. As a user, I want a console on a VM on another host to work the same as on the local host, so that where a VM runs doesn't matter to me.
18. As a user, I want my console to stay responsive while another viewer is on a slow link, so that one bad connection doesn't stall everyone.

### Users and admins: access

19. As a user, I want only VMs I own to offer me a console, and others to answer as not found, so that I can't see anyone else's screen.
20. As an admin, I want to open the console of any VM, including unowned ones made outside Rebroid, so that I can install, rescue and hand over machines.
21. As a user who may only view consoles, I want to watch without my keys, pointer, clipboard or resize reaching the guest, so that view-only means view-only even if my browser is tampered with.
22. As a user without clipboard permission, I want the guest's clipboard never sent to my browser, so that view-only access can't read copied secrets.
23. As an account owner, I want an open console closed within seconds when I sign out, my password changes, my account is disabled or I lose the console permission, so that revoked access doesn't linger.
24. As a user, I want my open console closed when an admin transfers the VM to someone else, so that the new owner's screen is theirs alone.
25. As a user, I want a console link that was minted for me useless to anyone else and useless after its first use or a minute, so that a leaked URL opens nothing.
26. As a user, I want a console minted for one run of a VM not to open a later run, so that an old grant can't reach a VM that was stopped and started.
27. As an operator, I want every console to close when I turn the VM feature off, so that "off" means off.
28. As an operator, I want no VNC password and no VNC port ever exposed to browsers or the network, so that the console adds no attack surface outside Rebroid.
29. As an operator, I want each user's console count limited, so that one user can't exhaust the orchestrator.

### Operators: hosts

30. As an operator of the local host, I want one extra read-only mount to make consoles work, so that setup stays a matter of the Compose file.
31. As an operator, I want a VM whose socket isn't reachable through the mounts to report that the console is unreachable and why, so that I can fix the mount instead of guessing.
32. As an admin adding an SSH host, I want the suggested `authorized_keys` line to allow exactly what the console needs, so that I don't have to work out OpenSSH options myself.
33. As an admin, I want the host page and health to say when an SSH host refuses console channels, so that I know to update the `authorized_keys` line or `sshd_config`.
34. As an operator, I want consoles on an SSH host to share one SSH session that closes when idle, so that opening ten consoles doesn't open ten SSH connections.
35. As an operator, I want a VNC password set outside Rebroid to keep working for virt-manager while Rebroid's console still opens, so that I don't have to remove it.
36. As an operator, I want console traffic, open counts and failures in metrics, so that I can size the orchestrator for many consoles.
37. As an operator, I want health to show console problems per host, without them changing the overall health that gates device pages, so that a console fault never blocks Android work.

### Audit

38. As an admin, I want every console open recorded in the activity log with the viewer, the VM and whether it allowed control, so that I can see who looked at or used which machine.
39. As an admin, I want console setup recorded in the activity log like other VM changes, so that XML edits made by Rebroid are traceable.
40. As an operator, I want each console's close outcome and duration in the orchestrator log, so that I can debug disconnects.

### Automations (shared infrastructure for phase 4)

41. As an automation author, I want screenshots of a VM's screen at a fixed resolution, so that coordinates in my steps stay stable between runs.
42. As an automation author, I want the resolution set in the guest where it supports resizing, and screenshots and pointer coordinates scaled when it doesn't, so that my steps work either way.
43. As an automation author, I want keys sent as scancodes, including modifiers and combinations such as Ctrl+Alt+Del, so that automations can do anything a keyboard can.
44. As an automation author, I want text typed according to the VM's keyboard layout, including Shift, AltGr and dead keys, so that special characters arrive correctly on a German or French guest.
45. As an automation author, I want characters the layout can't produce pasted through the clipboard, and the step to fail clearly if neither works, so that an automation never types the wrong text.
46. As an automation author, I want clipboard read and write offered only while the guest's agent is connected, so that a step can check before relying on it.
47. As an automation author, I want an absolute pointer with buttons and scrolling, so that I can click and drag in the guest.
48. As a user, I want to watch my VM's console while an automation runs on it, without my viewer's resize breaking the automation's coordinates, so that I can follow along.
49. As a user, I want to choose my VM's keyboard layout, US by default, so that automations type correctly on my guest.
50. As a developer, I want all automations on one VM to share one RFB connection, so that a run's helpers don't multiply connections.

### Developer

51. As a Rebroid developer, I want the console transport behind a port in the `libvirt` adapter, so that the domain never touches sockets, SSH or XML.
52. As a Rebroid developer, I want RFB parsing and the RFB client in a standalone package with no Rebroid concepts, so that protocol code is tested on its own and reusable.
53. As a Rebroid developer, I want the in-memory libvirt fake to serve a fake RFB server per VM, so that session, pipe and revocation tests run without QEMU.
54. As a Rebroid developer, I want the adapter's console tests to run against a containerised libvirtd with a TCG guest under podman, so that socket discovery, the XML edit and real QEMU VNC are covered without KVM.
55. As a Rebroid developer, I want the console session flow to reuse the Docker terminal's credential extraction and monitor patterns through a shared platform helper, so that VM code doesn't import device code.
56. As a Rebroid developer, I want console routes in the generated OpenAPI contract, so that the frontend gets typed DTOs.

## Implementation Decisions

### Ownership and module shape (ADR-0003)

- **`virtual-machines/console/`** owns console sessions:
  - the session store;
  - minting and admission;
  - the monitor (recheck, idle, lifetime);
  - the pipe;
  - the per-VM automation console and its lease contract;
  - console settings (keyboard layout);
  - console activity.

  Its controllers live with the module's others. The WebSocket route is registered on the Fastify instance in `main.ts`, like the Docker terminal and the VM event stream.
- **`libvirt/console/`** is the transport, behind a new contract, `LibvirtConsolePort` (`libvirt/contracts/libvirt-console.port.ts`). The port speaks of machines, sockets and capabilities, never XML.
  - It reads console info from the live and inactive XML.
  - It performs the setup edit.
  - It opens a byte stream to the VNC server.
  - It owns the per-host SSH console sessions.

  The transport belongs in the adapter: it needs the mounted directories, the SSH keys, the pinned host keys and the XML, and ADR-0003 keeps all of those there.
- **`packages/rfb`** is a new standalone package, `@rebroid/rfb`. Under the AGENTS.md rule it implements an external protocol, contains no Rebroid concepts and has one consumer, the orchestrator. It holds:
  - message framing and a streaming client-message parser for the pipe;
  - the server-side handshake toward QEMU and the client-side handshake toward the browser;
  - the automation RFB client: decoders, framebuffer, input, `SetDesktopSize`, extended clipboard;
  - keyboard layout tables (`@rebroid/rfb/keyboard`);
  - an in-memory fake RFB server (`@rebroid/rfb/testing`).

  RFB code is about 1,000 lines and has its own test suite, which makes it the libvirt-rpc case again.

  Licence: the package has no upstream code. The layout tables are generated from xkeyboard-config data, which is MIT-licensed. Default: AGPL-3.0-or-later like Rebroid, with the generated tables keeping their MIT notice. Open decision below.
- **`packages/libvirt-rpc`** gains a shared SSH session API (below). Channel forwarding is part of the SSH transport the package already implements, so it belongs there and not in the orchestrator.
- **A platform helper for browser credentials.** `terminalBrowserCredentials` in `docker-maintenance` moves to a platform location both consumers may import, such as `apps/orchestrator/src/browser-access/`, along with the "ask web with the service secret" fetch helper. VM code may not import device code. The Docker terminal's behaviour is unchanged and its specs pass as they are.
- **Boundary rules.**
  - Only `libvirt` imports `@rebroid/libvirt-rpc`.
  - Only `virtual-machines` imports `@rebroid/rfb`; `libvirt` doesn't need it, because it hands back bytes.
  - Phase 4 reaches the automation console only through `virtual-machines/contracts`.
  - The package consumer-count check lists `@rebroid/rfb` with exactly one consumer.

### Adapter contract

These shapes are decisions, not final code.

```ts
/** What a machine's console can do right now and after its next start. */
interface MachineConsoleInfo {
  ref: MachineRef;
  /** libvirt's domain id while running or paused; null when shut off. Part of the run identity. */
  domainId: number | null;
  vnc:
    | { state: 'ready'; socket: ConsoleSocket; passwordSet: boolean }
    | { state: 'restart-required' }            // inactive XML has the socket, the live one doesn't
    | { state: 'setup-required'; reason: 'no-vnc' | 'tcp-listen' | 'not-shared' }
    | { state: 'unreachable'; reason: 'outside-mounts' }; // local socket path not under a mounted directory
  pointer: 'tablet' | 'relative-only';
  clipboard:
    | { state: 'agent-connected' }
    | { state: 'agent-disconnected' }
    | { state: 'unavailable'; reason: 'no-channel' | 'spice-agent-channel' | 'host-too-old' };
}

interface LibvirtConsolePort {
  getConsoleInfo(ref: MachineRef, signal?: AbortSignal): Promise<MachineConsoleInfo>;
  /** Idempotent setup edit (ADR-0004). Returns when the change applies. */
  setUpConsole(ref: MachineRef, signal?: AbortSignal): Promise<{ appliesAt: 'now' | 'next-start' | 'already' }>;
  /**
   * A byte stream to the VNC server of the run named by `domainId`, plus the
   * password if one is set (from the secure XML, never logged or returned
   * past the domain's pipe). Rejects with InvalidState when the run changed.
   */
  openVnc(ref: MachineRef, domainId: number, signal?: AbortSignal): Promise<{ stream: Duplex; password: string | null }>;
}
```

- **Errors.** Reuses `LibvirtAdapterError` and its kinds:
  - socket refused or missing → `ConnectionLost`;
  - SSH channel open refused (`administratively prohibited`) → `Denied`, with the safe reason `console_forwarding_refused`, recorded per host;
  - path outside the mounts → `Unsupported`;
  - run changed → `InvalidState`.
- **Socket path.** Always the path in the live XML, never a guessed one.
  - **Local host:** the path must sit under one of the configured console directories (below), else `unreachable`. The mount uses the same path inside and outside the container, so no translation is needed. A configured prefix map is added only if a deployment needs it.
  - **SSH hosts:** the path is used as is.
- **Clipboard state** comes from the live XML.
  - libvirt records `state='connected'` on a virtio channel's target when the guest opens the port. Its `VSERPORT_CHANGE` handling covers every virtio channel; it raises a public event only for the guest agent.
  - So `agent-connected` is read on demand: at mint, at lease acquire, and when the automation console asks.
  - Ticket 14 checks this on a real guest. If libvirt doesn't record the state for `qemu-vdagent`, the fallback is to treat the channel as present-but-unknown and let a clipboard operation fail with `clipboard_unavailable`.
- **Fake.** `InMemoryLibvirt` implements the port. Each running machine gets a fake RFB server from `@rebroid/rfb/testing`, wired as a `Duplex` pair. Tests can script the console state, the password and failures.

### Graphics XML that Rebroid ensures (ADR-0004, ADR-0007)

```xml
<graphics type='vnc' sharePolicy='force-shared'>
  <listen type='socket'/>          <!-- libvirt generates the path -->
</graphics>
<input type='tablet' bus='usb'/>
<channel type='qemu-vdagent'>       <!-- libvirt 8.4+, QEMU 6.1+ -->
  <source><clipboard copypaste='yes'/><mouse mode='client'/></source>
  <target type='virtio' name='com.redhat.spice.0'/>
</channel>
```

- **Read-modify-define.**
  1. Read the XML with `VIR_DOMAIN_XML_INACTIVE | VIR_DOMAIN_XML_SECURE`. Without `SECURE`, a define would silently drop a `passwd` set outside Rebroid.
  2. Edit the DOM with the foundation's `XmlDocument`, which keeps comments, attribute order and unknown elements.
  3. Define the result.
  4. A transient domain answers `Unsupported`, because it has no inactive definition.
- **Changes, and nothing else:**
  - **VNC graphics.**
    - If a `<graphics type='vnc'>` exists, its `<listen>` children and its `listen`, `port`, `autoport`, `websocket` and `socket` attributes are replaced by one `<listen type='socket'/>`, and `sharePolicy` is set to `force-shared`.
    - `passwd`, `passwdValidTo`, `keymap` and every other attribute and child stay.
    - If none exists, one is added after the last existing `<graphics>`, or at the end of `<devices>`.
    - SPICE graphics are never touched.
  - **Tablet.** Add `<input type='tablet' bus='usb'/>` unless a tablet input exists.
  - **Clipboard channel.** Add the `qemu-vdagent` channel only when all of these hold:
    - the host's libvirt is 8.4 or newer and its QEMU is 6.1 or newer;
    - no channel already targets `com.redhat.spice.0` (a `spicevmc` channel means the VM uses SPICE's agent);
    - no `qemu-vdagent` channel exists.

    Otherwise `clipboard.unavailable` says why.
- **When it applies.**
  - Shut off: at the next start (`appliesAt: 'next-start'`, or `'already'` if nothing changed).
  - Running or paused: the define changes only the next boot, because a running domain's graphics listen can't be changed live (`updateDeviceFlags` only changes the password). `getConsoleInfo` reports `restart-required` until the VM is restarted, which the caller does with the existing lifecycle actions. Rebroid never restarts a VM to apply it.
  - No path is written, so libvirt generates `<libDir>/vnc.sock`. For the system instance that is `/var/lib/libvirt/qemu/domain-<id>-<name>/vnc.sock`, in libvirt's per-domain directory, which its AppArmor and SELinux drivers already label for QEMU. An explicit `socket=` under the mounted run directory would depend on each security driver allowing a path Rebroid chose. Ticket 14 checks the generated path; the adapter reads it from live XML either way.
  - `vnc_auto_unix_socket` in `qemu.conf` is not used: it only covers `<listen type='address'>` without an address.
- **Ordering and admission.** Setup is a VM change:
  - serialized in the foundation's per-machine keyed queue;
  - admitted under `vm_change`, so it's refused during a restore;
  - recorded in the activity log as "Console set up".
- **No password per grant.** Rebroid never sets a VNC password:
  - The socket is reachable only by root, the QEMU user and the SSH user, and the orchestrator is the only browser-facing client.
  - A per-grant password would be one shared password per VM, changed under viewers that are already connected. It adds nothing to the edge grant.
  - VNC passwords are DES with eight characters.
  - A password set outside Rebroid is kept, and the pipe answers VNC authentication with it.
  - `passwd=''` is never written, because it disables access.
- **Also out of scope here:** VMs Rebroid creates. Phase 5's create wizard writes the same elements, and that spec reuses this edit.

### Reaching the socket

- **Local host.**
  - The deployment adds a read-only bind mount of `/var/lib/libvirt/qemu` at the same path, beside the existing `/var/run/libvirt` mount.
  - Configuration: `LIBVIRT_CONSOLE_SOCKET_DIRS`, a list of absolute directories, defaulting to `/var/lib/libvirt/qemu` when the local host is enabled.
  - Connecting to a Unix socket through a read-only mount works: Linux doesn't apply the read-only check to socket inodes. Ticket 14 confirms this on a real host.
  - The orchestrator runs as root, so the directory's `0750 qemu` permissions don't stop it. Ticket 14 checks how an SELinux host labels the mount.
  - The test-stack override `deploy/compose.test-libvirt.yaml` gets the mount too.
- **SSH hosts.**
  - **The package API.** `packages/libvirt-rpc` exports `openSshSession(target, options): Promise<SshSession>`. It shares `connectSsh`'s host-key pinning, algorithm selection, keepalive, typed errors and abort handling, but runs no command:

    ```ts
    interface SshSession {
      openStreamLocal(socketPath: string, signal?: AbortSignal): Promise<Duplex>;
      readonly closed: Promise<void>;
      close(): Promise<void>;
    }
    ```

    `openStreamLocal` uses ssh2's `openssh_forwardOutStreamLocal`, the OpenSSH `direct-streamlocal@openssh.com` channel. A refusal rejects with a typed `SshChannelRefusedError`. Its `Duplex` queues writes until the channel opens: SPICE speaks first, and the spike lost frames without the queue. A later `openTcp` (for RDP) is out of scope.
  - **One console session per host**, separate from the libvirt RPC connections. It's opened on the first console, shared by every viewer and automation connection on the host, and closed 60 s after its last channel closes. The private key is opened for each connect, as the foundation's `SshHostTransport` does.
  - **The SSH user** must be able to connect to a socket in `/var/lib/libvirt/qemu/domain-*`, a directory owned by the QEMU user, mode `0750`. Root works. A non-root user needs to be in the QEMU user's group, which is `kvm` on Ubuntu and `qemu` on Fedora. That depends on QEMU's umask and libvirt's labels, so ticket 14 checks it. Until then, the operator docs say root or the group.
  - **The suggested `authorized_keys` line** changes from

    ```text
    restrict[,from="…"],command="virt-ssh-helper qemu:///system"
    ```

    to

    ```text
    restrict,port-forwarding[,from="…"],command="virt-ssh-helper qemu:///system"
    ```

    - `restrict` turns off every kind of forwarding, Unix sockets included; `port-forwarding` turns TCP and Unix-socket forwarding back on together, as one flag in OpenSSH.
    - The forced command applies only to session channels (exec, shell, subsystem), so forwarding channels aren't affected.
    - `AllowStreamLocalForwarding`, which defaults to `yes`, and `DisableForwarding` in `sshd_config` must not block it.
  - **The line can't keep TCP closed.** The spike's `permitopen="none"` doesn't work: OpenSSH rejects `none` in `authorized_keys`, which only `sshd_config`'s `PermitOpen` accepts, and any `permitopen` entry also restricts Unix-socket channels. So the line alone lets a leaked key open TCP connections from the host. Two things limit that:
    - The key is already root-equivalent through libvirt.
    - Rebroid also suggests a `Match` block for a dedicated SSH user. Ticket 09 found on OpenSSH 10.0 that `AllowTcpForwarding no|remote` and any `PermitOpen` entry also refuse `direct-streamlocal`, so the block keeps local TCP forwarding open and closes reverse forwards, X11 and the TTY:

      ```text
      Match User <user>
        AllowTcpForwarding local
        AllowStreamLocalForwarding local
        PermitListen none
        X11Forwarding no
        PermitTTY no
      ```

  - The public-key response from foundation ticket 06 gains this as a second field, `suggestedSshdConfig`, next to `authorizedKeysLine`. The RDP follow-up revisits both, because it needs TCP to guest addresses.
  - **Refusals.** A host that refuses `direct-streamlocal` records the safe reason `console_forwarding_refused` with a time. Health shows it, and the console mint answers 502 `console_forwarding_refused`.

### Console sessions and the grant flow

Prior art:
- **The Docker terminal.** Web authorizes the browser's cookie and origin through `/api/internal/docker-terminal/authorize` with the service secret, and the orchestrator rechecks it every 5 s with pings:
  - `docker-maintenance/containers/controllers/docker-terminal-websocket.ts`;
  - `services/docker-terminal-authorization.service.ts`;
  - `services/docker-terminal-session-monitor.ts`;
  - `services/docker-terminal-session.service.ts`;
  - `services/docker-terminal-stream.ts`;
  - `apps/web/src/app/api/internal/docker-terminal/authorize/route.ts`.
- **The device viewer grant.** Web mints through `issueViewerGrant` and `mintViewerGrant`, which check the identity, the account state, capability loss and pending revocation before and after minting. The sidecar admits a session bound to app, runtime and owner, and rechecks it every 10 s against `/api/internal/viewer/authorize`. Pending revocation is a `viewer-revocation` maintenance job with per-kind steps:
  - `apps/web/src/server/orchestrator/applications/viewer-grant-access.ts`;
  - `apps/display-sidecar/src/modules/display/display-viewer-access.service.ts`;
  - `apps/web/src/shared/permissions/viewer-capabilities.ts`;
  - `apps/web/src/server/persistence/web-maintenance-repository.ts`.
- **The VM event stream** (foundation ticket 09): a single-use token minted for a caller scope, then a WebSocket.

The flow:

1. **Mint.** `POST /virtual-machines/hosts/{hostId}/machines/{uuid}/console/sessions`, with the caller headers `x-rebroid-vm-user` and `x-rebroid-vm-scope` and the body `{ capabilities: { control: boolean, clipboard: boolean } }`. Web decides the capabilities from permissions, and `view` is implied. The orchestrator:
   - checks the feature, the scope (a machine outside it answers 404) and the host (503 when it isn't connected);
   - reads `getConsoleInfo`, and checks that the machine is running or paused (409 `console_unavailable_state`) and that `vnc.state` is `ready` (409 `console_setup_required`, `console_restart_required` or `console_unreachable`, with the reason);
   - checks the limits (429 `console_session_limit`);
   - stores a session in memory: `id` (random UUID), `userId`, `scope`, `hostId`, `uuid`, `domainId`, `capabilities`, `createdAt`, `admitBy` (now + 60 s), `admitted: false`;
   - returns `{ sessionId, path: '/console/vm/sessions/<id>', expiresAt, capabilities, clipboard: <state>, pointer, resizable: 'unknown' }`.

   `clipboard: true` is accepted even while the agent is disconnected, because the agent may connect later. Sessions are never persisted: an orchestrator restart ends them all.

   The BFF route that calls this, and its `mintViewerGrant`-style checks, belong to the frontend spec. That spec must repeat the account, capability-loss and pending-revocation checks after the mint, as `mintViewerGrant` does.
2. **Connect.** The browser opens `wss://<edge>/console/vm/sessions/<id>`. The edge gets:

   ```nginx
   location ^~ /console/vm/sessions/ {
     proxy_pass http://rebroid_orchestrator;
     proxy_http_version 1.1;
     include /opt/rebroid-edge/proxy-headers.conf;
     proxy_buffering off;
     proxy_request_buffering off;
     proxy_read_timeout 60s;   # the orchestrator pings every 10 s
     proxy_send_timeout 60s;
   }
   ```

   `/console/` isn't served by web today. Any other path under it falls through to web's 404.
3. **Admit.** In `preValidation`, like the terminal:
   - Parse the session id, and take the browser credentials with the shared helper (session cookie only, origin equal to host).
   - Look up the session. An unknown, expired or already admitted id answers 403, the same as a refused one, so ids can't be probed.
   - Call web: `GET /api/internal/vm-console/authorize`, with the cookie, forwarded host and protocol, the service secret, and headers naming the session's `userId`, `hostId` and `uuid`.
   - Web answers `{ userId, accountSessionId, capabilities: { control, clipboard } }` or 403. It returns 403 when:
     - the account isn't the session's user;
     - a `vm-console` viewer revocation is pending for the account;
     - the account lacks the console permission;
     - the feature is off.
   - The orchestrator admits only if the user matches and the session's capabilities are a subset of the account's. Then, in the domain: the feature is on, the machine is still visible to the stored scope with its current owner, the state is running or paused, and the live `domainId` equals the session's.
   - The session is marked admitted before the upgrade completes, which makes it single-use.
4. **Pipe** (below), wrapped in a monitor modelled on `monitorDockerTerminalSession`:
   - setup timeout 10 s;
   - recheck and ping every 10 s;
   - idle timeout 60 min without user input (key, pointer or clipboard; framebuffer requests don't count);
   - lifetime 8 h;
   - all configurable.

   Each recheck calls web again, and closes the socket if the user, account session or capabilities changed, or if the call fails. A capability loss closes the socket rather than downgrading it, as the sidecar does.
5. **Revocation.** The domain closes a session at once, without waiting for the next recheck, when:
   - **Lifecycle.** An `InventoryChange` reports the machine `stopped` or `undefined`.
   - **Run identity.** On `resynced`, the machine's live `domainId` differs.
   - **Host.** The host's console transport fails. A `disconnected` event connection alone doesn't close an admitted local session whose socket still works; it does drop sessions that haven't been admitted yet.
   - **Owner.** The owner changes (from the metadata store), for sessions minted with scope `owner`.
   - **Feature.** The feature turns off.
   - **Account.** Web's viewer-revocation maintenance job gains a step, `vm-console`, that calls a new orchestrator endpoint, `POST /virtual-machines/console/sessions/revoke { ownerUserIds }`, in batches of 256 like `revokeViewerSessionsForUsers`. `hasPendingViewerRevocation(userId, 'vm-console')` blocks authorize until the step completes. Jobs already queued pick the new step up, because steps are tracked by name. The job is enqueued on the paths that revoke viewers today:
     - sign-out of all sessions;
     - password change;
     - disable;
     - permission change;
     - deletion.
   - **Shutdown.** The orchestrator closes consoles on shutdown (`beforeApplicationShutdown`, as the terminal does).

   Reboots, resets, pauses and resumes don't close a console.
6. **Admins.** Scope `all` may open any VM's console, unowned ones included, with the capabilities web grants from the admin's permissions. This differs from devices, where an admin viewing another user's device gets no control (`ownedViewerCapabilities`). It follows the glossary's "admins act on everything" for VMs, and outside VMs need an admin to install or rescue them. Open decision below.

### The pipe

- **Order.**
  1. Open upstream with `openVnc`.
  2. Do the QEMU-side handshake.
  3. Do the browser-side handshake.
  4. Send QEMU's `ServerInit` to the browser unchanged.
  5. Splice.

  Upstream failures therefore close the socket before the browser has done any RFB.
- **QEMU side.**
  - Version: accept 3.3, 3.7 and 3.8, and answer 3.8 when offered.
  - Security: `None` (1) when offered. `VNC Authentication` (2) with the password from the secure XML. VeNCrypt or SASL fail with `console_auth_unsupported`.
  - `ClientInit` with the shared flag set to 1. QEMU with `force-shared` disconnects a client that sends 0, so the browser's flag is never passed through.
- **Browser side.** Rebroid offers `RFB 003.008` and only security type `None`, then sends `SecurityResult` OK. It reads the browser's `ClientInit` and ignores its flag.
- **Client-to-server filtering.** A streaming parser over a closed set of client messages. An unknown type, an oversized message or a malformed length closes the socket with `protocol_error`, because the pipe can't know the length of an unknown type.

  | Type | Message | Length | Rule |
  |---|---|---|---|
  | 0 | SetPixelFormat | 20 | pass |
  | 2 | SetEncodings | 4 + 4n, n ≤ 64 | pass after filtering pseudo-encodings |
  | 3 | FramebufferUpdateRequest | 10 | pass |
  | 4 | KeyEvent | 8 | needs `control` |
  | 5 | PointerEvent | 6 | needs `control` |
  | 6 | ClientCutText | 8 + length (an S32 below 0 is extended) | needs `clipboard`; text up to 256 KiB, extended up to 256 KiB compressed |
  | 150 | EnableContinuousUpdates | 10 | pass |
  | 248 | ClientFence | 9 + n, n ≤ 64 | pass |
  | 251 | SetDesktopSize | 8 + 16n, n ≤ 16 | needs `control`, and no automation holding the resolution |
  | 255/0 | QEMU Extended Key Event | 12 | needs `control` |
  | 255/1 | QEMU audio | 4 or 10 | dropped (noVNC has no audio) |

  Dropped messages are consumed and discarded, and the connection stays open.
- **Pseudo-encoding filter on SetEncodings.**
  - Without `clipboard`, the extended clipboard pseudo-encoding (`0xC0A1E5CE`) is removed, so QEMU never registers the viewer as a clipboard peer and never sends it the guest's clipboard.
  - The QEMU audio pseudo-encoding (−259) and XVP (−309) are always removed.

  Server-to-client bytes are spliced untouched. A seam 2 test asserts against real QEMU that a client without the encoding receives no `ServerCutText` when the guest's clipboard changes. If QEMU does send legacy cut text, the decision changes to filtering `ServerCutText` in a server-message parser. That parser needs every rectangle encoding QEMU offers, so it would be a ticket of its own.
- **Backpressure.**
  - Server to client: QEMU sends only what the client requests, unless continuous updates are on. The pipe also pauses reading upstream while the WebSocket's `bufferedAmount` is over 8 MiB, resumes it under 2 MiB, and closes with `slow_client` after 30 s paused. One slow viewer affects only its own upstream connection, because QEMU encodes for each client.
  - Client to server: the upstream write buffer is capped at 1 MiB, and going over it closes the socket.
- **Frame limit.** The WebSocket plugin's `maxPayload` is global, and today it is the terminal's 16 KiB. It is raised to the largest route limit, 512 KiB, and each route enforces its own. The terminal already checks `terminalFrameLimit` on every frame, and the automation and VM event streams get a check where they lack one. The console route limits a single frame to 512 KiB; RFB messages may span frames, and the parser buffers at most one message.
- **Limits.**
  - At most 4 viewer sessions per VM.
  - At most 4 open consoles per user, across VMs.
  - At most 64 in the orchestrator, all configurable.

  Automation connections are separate (below). Over a limit, the mint answers 429. At admission, a race past the limit closes with 1013.
- **Close codes.**
  - 1000: `machine_stopped`, `idle`, `expired`, `closed`.
  - 1008: `revoked` or `denied`.
  - 1011: `upstream_failed`, `console_auth_unsupported` or `protocol_error`.
  - 1013: `limit`.

  Each reason string comes from a closed list and never includes upstream text.

### The automation console (phase 4 infrastructure)

- **Contract** in `virtual-machines/contracts/vm-console-automation.port.ts`. These shapes are decisions, not final code:

  ```ts
  interface VmConsoleAutomationPort {
    /** One lease per caller; leases on one VM share one RFB connection. */
    acquire(ref: MachineRef, options: { resolution: { width: number; height: number }; viewerInput: 'allow' | 'block'; signal?: AbortSignal }): Promise<VmConsoleLease>;
  }

  interface VmConsoleLease {
    readonly resolution: { width: number; height: number };
    readonly mode: 'native' | 'scaled';
    screenshot(signal?: AbortSignal): Promise<{ png: Buffer; width: number; height: number }>;
    keys(sequence: KeyStroke[], signal?: AbortSignal): Promise<void>;  // scancodes, down/up, with pacing
    typeText(text: string, options?: { pasteChord?: KeyStroke[]; signal?: AbortSignal }): Promise<void>;
    pointer(event: { x: number; y: number; buttons: number }, signal?: AbortSignal): Promise<void>;
    clipboard(): Promise<{ read(signal?: AbortSignal): Promise<string>; write(text: string, signal?: AbortSignal): Promise<void> } | null>;
    readonly ended: Promise<VmConsoleEndReason>;
    release(): Promise<void>;
  }
  ```

  Phase 4 authorizes leases through its run reservation. The console doesn't check users: the contract is for in-process callers that have already authorized the run, the way automations use device ports.
- **One connection per VM.**
  - The first lease opens an RFB client through `openVnc` with the same run binding. Later leases share it, and it closes when the last lease is released.
  - It ends, and every lease's `ended` settles, on the same lifecycle, run-identity, host and feature events as viewer sessions.
  - It doesn't count against viewer limits. An orchestrator-wide automation limit (default 32) applies.
- **The client** (`@rebroid/rfb`):
  - RFB 3.8 with a shared `ClientInit`;
  - encodings: Raw, CopyRect, ZRLE (`node:zlib`), and Zlib;
  - pseudo-encodings: DesktopSize, ExtendedDesktopSize, QEMU Extended Key Event, extended clipboard;
  - a 32-bit framebuffer kept current with incremental update requests while leased;
  - PNG encoding with `node:zlib`, with no image dependency.

  Raw is preferred locally and ZRLE over SSH.
- **Fixed resolution.**
  1. At acquire, if no lease holds a resolution yet, send `SetDesktopSize` once QEMU has sent an ExtendedDesktopSize rectangle.
  2. Status 0, or 4 ("forwarded") followed within 5 s by a framebuffer of the requested size, means `native`.
  3. Any other status, or no change within 5 s, means `scaled`: screenshots are resampled to the logical resolution, and pointer coordinates are mapped back to the framebuffer, both nearest-neighbour or bilinear and deterministic.
  4. While leases exist, a guest-side size change switches to `scaled` without changing the coordinates steps see.
  5. When the last lease is released, the previous size is requested again, best effort.

  A second lease asking for a different resolution is refused with `console_resolution_conflict`.
- **Coexistence with viewers.**
  - While a lease holds the resolution, the pipe drops viewers' `SetDesktopSize`.
  - With `viewerInput: 'block'`, it also drops viewers' key and pointer input for that VM. Clipboard and view are unaffected.
  - The domain announces the state on the VM event stream as `console: { automation: 'idle' | 'active', viewerInput }`, so the frontend can show it.
  - Phase 4 chooses the default for `viewerInput`.
- **Keys.** `KeyStroke` is `{ code: string; down: boolean }`, using `KeyboardEvent.code` names, the same names noVNC uses for scancodes. They map to QEMU Extended Key Events (scancode plus keysym), with a configurable pacing of 10 ms by default. Combinations are explicit down and up sequences.
- **Text.**
  1. For each character, look it up in the VM's layout table (`@rebroid/rfb/keyboard`). Entries give the key and modifiers (Shift, AltGr), or a dead-key sequence.
  2. Runs of characters the layout can't produce are pasted: write the clipboard, send the paste chord (Ctrl+V by default; the caller may pass another), then restore the previous clipboard content where it could be read.
  3. If the clipboard is unavailable, `typeText` fails before sending anything with `text_untypable` and lists the characters. It never sends a partial or substituted string.
- **Layout tables.** Generated once from xkeyboard-config symbols by a checked-in script, and stored as data. First set: `us`, `gb`, `de`, `fr`, `es`, `it`, `pl` (programmer), `se` and `ch-de`. Windows layouts match these for printable characters. A test checks each table against the US base for unshifted letters and digits. More layouts are data-only additions.
- **Per-VM layout.**
  - A nullable column on the foundation's machine metadata table, `keyboard_layout`, added by its own migration. Null means `us`.
  - It is Rebroid's own data about the machine, like tags, not libvirt configuration. An ADR-0004 note is drafted in Further Notes.
  - `PUT …/machines/{uuid}/console/settings { keyboardLayout }` is open to the owner or `all`, and the value is validated against the table list.
- **Clipboard.** Available only when `getConsoleInfo` reports `agent-connected`. It uses extended-clipboard text: caps, then notify, request and provide.
  - A VM that uses SPICE (a `spicevmc` channel) reports `spice-agent-channel`. The SPICE follow-up adds the minimal SPICE-agent clipboard path that ADR-0007 describes.
  - On hosts below libvirt 8.4, the clipboard is unavailable (`host-too-old`). That includes Ubuntu 22.04, which ships libvirt 8.0, so automations there type only what the layout produces.
- **Fallback when the VM has no VNC.** libvirt's screenshot and send-key fallback from the parent spec is left to phase 4. The contract above is the one phase 4 implements against.

### Reporting

- **Activity.** These go through the foundation's activity outbox (ticket 12), with the calling user as actor:
  - `vm.console.opened` with `{ hostId, uuid, control, clipboard }`, once per admitted session;
  - `vm.console.setup` with `{ appliesAt }`.

  Closes aren't audited; they go to the log.
- **Log.** `vm.console.open` and `vm.console.close`, with a random console id, the user, host, UUID, capabilities, outcome (a close reason), duration and bytes in each direction. They never include cookies, passwords or upstream text.
- **Metrics**, next to the foundation's libvirt metrics:
  - open viewer sessions and automation connections, per host;
  - mints and admissions by outcome;
  - closes by reason;
  - bytes in each direction;
  - SSH console sessions and channel opens per host, with failures by kind.
- **Health.** The VM health contribution's entry for each host gains `console: { lastFailure: { reason, at } | null, sshSession: 'open' | 'idle' | 'n/a' }`. It never changes the top-level `ok`.
- **Feature flag.** No new flag. Everything here is gated by `feature.virtual-machines`, with policy `block_new`:
  - mints are refused while it's off;
  - turning it off closes every console and automation connection.

  The web authorize route also checks it.
- **Errors, HTTP.** The foundation's mapping, plus:

  | Error | Response |
  |---|---|
  | Machine not running or paused | 409 `console_unavailable_state` |
  | Setup needed, restart needed, unreachable | 409 `console_setup_required` / `console_restart_required` / `console_unreachable`, with `reason` |
  | Limit | 429 `console_session_limit` |
  | SSH channel refused | 502 `console_forwarding_refused` |
  | Transient domain on setup | 422 (`Unsupported`) |
  | Unknown layout | 400 |

### HTTP and WebSocket contracts

These are internal orchestrator routes: behind the shared secret, with the caller headers from the foundation, behind `RequiresFeature('feature.virtual-machines')` and in OpenAPI.

| Route | Purpose |
|---|---|
| `GET …/machines/{uuid}/console` | `MachineConsoleInfo` as a DTO (no socket path; `passwordSet` becomes `hasPassword`), plus the keyboard layout and the automation state |
| `POST …/machines/{uuid}/console/setup` | Graphics setup; `{ appliesAt }` |
| `POST …/machines/{uuid}/console/sessions` | Mint; body `{ capabilities }`; returns the session |
| `PUT …/machines/{uuid}/console/settings` | `{ keyboardLayout }` |
| `POST /virtual-machines/console/sessions/revoke` | `{ ownerUserIds }`, from web's maintenance job; no caller headers |
| WebSocket `/console/vm/sessions/{id}` | Browser console; reached through the edge only |

On the web side, the internal route `GET /api/internal/vm-console/authorize` sits behind the service secret, modelled on `docker-terminal/authorize`. It goes with a `vm-console` step in `ViewerRevocationStep` and `ViewerRevocationKind`, and three console permission ids in the shared permission list: `virtual-machines:open-console`, `virtual-machines:control-console` and `virtual-machines:sync-console-clipboard`. The permission editor's grouping and the rest of the VM permission ids stay in the frontend spec. Open decision below.

### Configuration

| Setting | Default |
|---|---|
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu` |
| `VM_CONSOLE_MAX_PER_VM` | 4 |
| `VM_CONSOLE_MAX_PER_USER` | 4 |
| `VM_CONSOLE_MAX_SESSIONS` | 64 |
| `VM_CONSOLE_MAX_AUTOMATION` | 32 |
| `VM_CONSOLE_IDLE_MINUTES` | 60 |
| `VM_CONSOLE_MAX_HOURS` | 8 |

All are validated in the orchestrator's config schema and listed in `.env.example`. The operator docs gain them with the frontend spec.

### Schema changes

- One orchestrator migration: `keyboard_layout` on the machine metadata table.
- No web migration: the revocation step is a value inside the existing JSON column.

## Testing Decisions

- **A good test** checks what a caller sees:
  - for the domain: HTTP responses, WebSocket bytes and close codes, activity deliveries and lease results;
  - for the adapter: contract results and errors;
  - for the package: bytes in and bytes out.

  Tests don't reach into the session store, the parser's buffers or the framebuffer.
- **Seam 1: the Nest app with fakes.**
  - The real VM module, with `InMemoryLibvirt` extended with `LibvirtConsolePort`. Each running machine gets a fake RFB server from `@rebroid/rfb/testing`, which can require VNC auth, record received client messages, push framebuffer updates and clipboard, and answer `SetDesktopSize` with any status.
  - A fake web authorize server, like the terminal's specs use, that can switch the account, capabilities and revocation per call.
  - Scenarios:
    - mint by scope;
    - every 409 and 429;
    - single use and expiry;
    - admission refusals that look the same for unknown and refused ids;
    - the handshake on both sides, VNC auth upstream and the shared flag forced;
    - each filter row and the pseudo-encoding filter;
    - protocol errors;
    - backpressure pause and `slow_client`;
    - idle and lifetime;
    - recheck revocation and capability loss;
    - closing on stop, undefine, run change after resync, owner change, feature off and the revoke endpoint;
    - limits;
    - activity events;
    - console setup through the fake;
    - the layout route;
    - automation leases: sharing, resolution `native` and `scaled`, a resolution conflict, viewer resize dropped while leased, `viewerInput: 'block'`, `typeText` with layout and paste and `text_untypable`, clipboard gating, and `ended` on stop.

  Prior art: the Docker terminal session, monitor and stream specs; the display viewer access spec; the foundation's VM API and stream specs.
- **Package tests (`@rebroid/rfb`).** Pure unit tests:
  - the parser against every message type, split at every byte boundary;
  - both handshakes;
  - the decoders on recorded QEMU frames (captured once in seam 2 and stored as fixtures);
  - PNG output;
  - layout tables.

  `packages/libvirt-rpc` gets unit tests for `openSshSession`, using the package's existing ssh2 test server: channel open, refusal, queued writes before open, close and abort.
- **Seam 2: the adapter against a containerised libvirtd with a TCG guest.**
  - **The harness.** An integration image under podman: Debian, libvirtd with the QEMU driver running `qemu:///system` (`<domain type='qemu'>`, no KVM), `sshd`, and a tiny guest (the spike's Debian kernel plus a busybox initramfs, with `virtio-vga`).
  - **The test runner** runs in a second container that shares the libvirt run directory and `/var/lib/libvirt/qemu` with it, the way the deployment mounts them. On macOS, a Unix socket can't cross podman's VM boundary.
  - **It covers:**
    - setup on a shut-off and a running VM (`next-start` and `restart-required`), keeping a `passwd` and unknown elements;
    - the generated socket path in live XML;
    - `openVnc` through the mount;
    - VNC auth with a password set outside Rebroid;
    - `SetDesktopSize` status 4 and the new size;
    - no `ServerCutText` without the clipboard encoding;
    - `openVnc` over SSH with each `authorized_keys` variant: `restrict` alone refused; `restrict,port-forwarding` allowed; the `Match` block refusing `direct-tcpip` while allowing streamlocal;
    - the console contract suite.

    That variant check settles the OpenSSH behaviour without a KVM host.
  - **If libvirtd's QEMU driver won't run under podman** (cgroups, `/dev/kvm` probes), the harness falls back to QEMU started directly for the RFB and SSH checks. The libvirt-level checks then move to ticket 14, and the ticket says so in its Answer.
  - It runs as an integration script outside the default `pnpm test`, next to the foundation's.
- **One contract suite, two bindings.** The console port's behaviours are written once and run against the fake and the real daemon:
  - the info states;
  - setup idempotence;
  - `openVnc` with the right and the wrong `domainId`;
  - the error kinds.
- **Boundaries.** `pnpm boundaries` covers the new package rule and the platform helper move.
- **KVM host checklist (ticket 14).** The items that need a real host, run once one is available.

## Out of Scope

- **Frontend.** The noVNC viewer and its toolbar, BFF mint and setup routes, pages, the permission editor grouping, and operator docs. They go in the frontend spec. That spec pins noVNC past 1.7.0, or loads it as its own ESM chunk, because 1.7.0 still has a top-level `await` in `core/util/browser.js`.
- **SPICE** through spice-html5, including the SPICE-agent clipboard path for automations on SPICE VMs. That is a follow-up spec.
- **RDP** through IronRDP with the orchestrator as RDCleanPath gateway, TCP channels on the SSH console session, and the RDP firewall path on the local host (relay or allow rule, ADR-0007). That is a follow-up spec.
- **Phase 4 itself:** automation targets, preparation, generic commands, and libvirt screenshot and send-key fallbacks. This spec delivers only the lease contract and its implementation.
- **Serial console.**
- **Lossy VNC** (ADR-0007 keeps VNC lossless).
- **Audio over VNC.**
- **VMs Rebroid creates** (phase 5), which reuse the setup edit.
- **Console recording.**
- **Moving the device viewer onto shared console pieces** (ADR-0002: only when both need it).

## Further Notes

- **Dependencies on the foundation.**
  - Every orchestrator ticket here needs `feat/vm-foundation` merged into `dev`.
  - Setup needs foundation ticket 11 (the keyed queue and `vm_change`) and ticket 12 (the activity outbox).
  - Sessions need tickets 09 (scope, stream wiring), 10 (owners), 11 and 12.
  - SSH consoles need ticket 06.
  - Tickets 01 and 02 (the packages) can start now.
- **No Linux KVM machine is available right now.** Seam 2 runs QEMU with TCG under podman. Ticket 14 holds everything that needs a real host.
- **ADR-0007 corrections.** Each is a statement the sources contradict.
  1. "On the local host, the orchestrator reaches QEMU's sockets through the mounted libvirt directory." libvirt generates the VNC socket in `<libDir>/vnc.sock`, under `/var/lib/libvirt/qemu/domain-…/`. That is not under the mounted `/var/run/libvirt`, so a second, read-only mount is needed.
  2. "adds `port-forwarding` and `permitopen` limited to what RDP needs." For the VNC baseline, `permitopen` can't be used at all: `none` is invalid in `authorized_keys`, and any entry also restricts Unix-socket channels. The RDP spec has to solve this, probably with `sshd_config` `Match` and `PermitOpen`, and must check that `PermitOpen` doesn't also cut streamlocal there.
  3. The VNC clipboard needs libvirt 8.4 for `qemu-vdagent`, above the supported floor of 8.0. Ubuntu 22.04 hosts get no VNC clipboard.
- **Draft ADR-0007 amendment** (replace the local-host sentence and the remote-host consequence):

  > On the local host, the orchestrator reaches QEMU's VNC sockets through a read-only mount of libvirt's QEMU state directory (`/var/lib/libvirt/qemu`), where libvirt generates them, beside the mounted run directory. … Remote hosts need forwarding allowed for Rebroid's key: the suggested `authorized_keys` line keeps `restrict` and the forced `virt-ssh-helper` and adds `port-forwarding`. OpenSSH can't keep TCP closed from `authorized_keys` while allowing Unix-socket channels, so Rebroid also suggests an `sshd_config` `Match` block that closes what it can (`AllowTcpForwarding local`, `AllowStreamLocalForwarding local`, `PermitListen none`; OpenSSH refuses Unix-socket channels under `AllowTcpForwarding no`, so local TCP stays open). The VNC clipboard needs libvirt 8.4 or newer.

- **Draft ADR-0005 amendment** (Consequences):

  > Console traffic for a remote host uses Unix-socket channels on one SSH session per host, separate from the libvirt connections and opened on demand. The local host needs `/var/lib/libvirt/qemu` mounted read-only as well.

  Also reword the agent container's "console tunnelling" under Considered options, since SSH covers it.
- **Draft ADR-0006 amendment.** The suggested line becomes `restrict,port-forwarding`, an optional `from=` and the forced `virt-ssh-helper`, with the `Match` block above as a second suggestion.
- **Draft ADR-0004 note.** "Rebroid stores only its own data about a machine … its owner, tags and notes" becomes "… its owner, tags, notes and console settings such as the guest's keyboard layout." The keyboard layout describes the guest, not libvirt configuration.
- **Draft glossary entries.**

  > **Console**:
  > The browser view of a **Virtual machine**'s screen with its keyboard and pointer, through QEMU's VNC server (later SPICE or RDP). Distinct from the serial console.
  > _Avoid_: Viewer (that is the **Device** screen), remote desktop (when VNC is meant)
  >
  > **Console session**:
  > One single-use grant to open a **Console**, bound to the viewing user, the VM and its current run, with view, control and clipboard capabilities.

- **Foundation follow-ups.**
  - Ticket 06's `authorizedKeyLine` (`libvirt/hosts/authorized-key.ts`) and its spec change in ticket 09 here.
  - The foundation spec's user story 29 summary already carries the listen kind and socket path. Console info adds the inactive XML and the domain id.
- **Sizing.** At about 100 VMs with a few consoles each, the pipe is cheap (3–4 % of a core at 27 MiB/s in the spike), but the orchestrator's network becomes the console path. The metrics in ticket 06 feed the parent spec's open profiling question.

## Open decisions for the user

**Decided (2026-12-17):** all four as the default. `@rebroid/rfb` is AGPL-3.0-or-later. Admins have full control of any VM. The three console permission ids are added in this spec. Rebroid suggests both the `authorized_keys` line and the `sshd_config` `Match` block.


1. **`@rebroid/rfb` licence.** AGPL-3.0-or-later (default), or MIT. MIT would make the package reusable outside Rebroid, since it has no upstream.
2. **Admins' control on other users' VMs.** The default lets admins control any VM. The alternative mirrors devices, where admins get view-only on VMs owned by someone else and full control only on unowned VMs.
3. **Console permission ids in this spec.** The default adds the three ids now, so the authorize route is complete. The alternative waits for the frontend spec and keeps the route admin-only until then.
4. **Suggesting the `sshd_config` `Match` block.** The default shows both the line and the block. The alternative shows only the line, accepting TCP forwarding for a leaked key, which is already root-equivalent through libvirt.

## Tickets

Graph:
- 01, 02 and 12 can start now (the two packages and the platform helper).
- 03 needs `feat/vm-foundation` on `dev` (foundation 05–10).
- 04 needs 03.
- 05 needs 03 and foundation 11 and 12.
- 06 needs 02, 03, 12 and foundation 09–12.
- 07 needs 06.
- 08 needs 06 and foundation 10.
- 09 needs 01, 03, 06 and foundation 06.
- 10 needs 02.
- 11 needs 02 and the merged foundation (metadata table, foundation 10).
- 13 needs 07, 10 and 11.
- 14 needs 04, 05, 09, 13 and a Linux KVM machine.

Tickets:
- [01 Shared SSH sessions with Unix-socket channels in libvirt-rpc](issues/01-libvirt-rpc-ssh-session-streamlocal.md)
- [02 RFB package: handshakes, client-message filter and fake server](issues/02-rfb-package-pipe-side.md)
- [03 Console transport in the libvirt adapter (local host)](issues/03-console-transport-local.md)
- [04 Seam 2 harness: libvirtd and a TCG guest under podman](issues/04-console-seam-2-harness.md)
- [05 Console setup: graphics XML edit and console info](issues/05-console-setup.md)
- [06 Console sessions: mint, edge route, web authorize and the view-only pipe](issues/06-console-sessions-view-only.md)
- [07 Control and clipboard capabilities in the pipe](issues/07-console-control-and-clipboard.md)
- [08 Console revocation: owner, account, run identity and feature](issues/08-console-revocation.md)
- [09 Consoles on SSH hosts and the new authorized_keys suggestion](issues/09-console-ssh-hosts.md)
- [10 RFB automation client](issues/10-rfb-automation-client.md)
- [11 Keyboard layout tables and the per-VM layout setting](issues/11-keyboard-layouts.md)
- [12 Platform browser-access helper and WebSocket frame limits](issues/12-browser-access-helper.md)
- [13 Shared automation console and lease contract](issues/13-automation-console-lease.md)
- [14 KVM host verification for consoles](issues/14-kvm-host-verification.md)
