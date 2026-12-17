# Console transport in the libvirt adapter (local host)

Status: resolved
Type: task
Blocked by: `feat/vm-foundation` merged into `dev` (foundation 05–10)

Spec: ../spec.md (Adapter contract; Reaching the socket: local host).

In `libvirt`:
- **Contract.** Add `contracts/libvirt-console.port.ts` with `MachineConsoleInfo` and `LibvirtConsolePort` (`getConsoleInfo` and `openVnc`; `setUpConsole` comes in ticket 05), bound to a token.
- **`getConsoleInfo`** reads the live XML, and the inactive XML for `restart-required`, and reports:
  - the domain id;
  - the VNC state, with its reasons: `no-vnc`, `tcp-listen`, `not-shared`, `outside-mounts`;
  - `hasPassword`, from the secure XML (the password itself never leaves the port's `openVnc`);
  - the pointer;
  - the clipboard state: the `qemu-vdagent` channel and its target `state`, `spicevmc` on `com.redhat.spice.0`, and the host's version below libvirt 8.4 or QEMU 6.1.
- **`openVnc(ref, domainId)`** on the local host:
  1. re-read the live XML;
  2. answer `InvalidState` if the domain id differs;
  3. check that the socket path is under `LIBVIRT_CONSOLE_SOCKET_DIRS`;
  4. `net.connect` with a 5 s connect deadline;
  5. return the stream and the password, or null.

  Errors map to the spec's kinds.
- **Configuration.** `LIBVIRT_CONSOLE_SOCKET_DIRS`, validated as absolute paths, defaulting to `/var/lib/libvirt/qemu` when the local host is enabled. Add the read-only mount to `deploy/compose.test-libvirt.yaml`.
- **Fake.** `InMemoryLibvirt` implements the port, with scriptable info per machine and a fake RFB server (`@rebroid/rfb/testing`) per running machine. It needs ticket 02 for the server; until 02 lands, a stub `Duplex` that tests can drive is enough.
- **Contract suite.** Write the console contract suite (info states, a wrong `domainId`, error kinds) and run it against the fake. Ticket 04 runs it against the real daemon.
- **XML fixtures** for the parser: a VNC socket listen, VNC on TCP, `force-shared` missing, `qemu-vdagent` connected and disconnected, `spicevmc`, and a password.

Done when: parser unit tests on the fixtures; the contract suite passes on the fake; `pnpm check` and `pnpm boundaries` pass.

## Answer

The libvirt adapter has a console port (`LIBVIRT_CONSOLE`). `getConsoleInfo` reads the live XML with the secure flag and, for a running machine, the inactive XML, and reports the domain id, the VNC state (`ready`, `restart-required`, `setup-required` with `no-vnc`/`tcp-listen`/`not-shared`, `unreachable` with `outside-mounts`), `passwordSet`, the pointer and the clipboard (agent connected or disconnected, or unavailable as `no-channel`, `spice-agent-channel` or `host-too-old` below libvirt 8.4 / QEMU 6.1). `openVnc` on the local host re-reads the XML, checks the domain id (before and after the XML read and after connecting), checks the socket path against `LIBVIRT_CONSOLE_SOCKET_DIRS` (lexically and after resolving symlinks), connects with a 5 s deadline and returns the stream and the password or null; errors map to `InvalidState`, `Unsupported`, `ConnectionLost`, `Denied` and `Timeout`. `LIBVIRT_CONSOLE_SOCKET_DIRS` is validated (absolute, not `/`) and defaults to `/var/lib/libvirt/qemu` with the local host; the test-stack override mounts it read-only. `InMemoryLibvirt` implements the port with scriptable console data and a pluggable VNC endpoint factory (stub `Duplex` pairs by default, ready for ticket 02's fake RFB server). The console contract suite runs on the fake; parser tests use hand-written fixtures. Deviations: `ConsoleSocket.path` is null while shut off; SSH hosts answer `Unsupported` from `openVnc` until ticket 09; the fake uses stub Duplexes until the RFB package lands; ADR-0007 and ADR-0005 got their local-host amendments only.
