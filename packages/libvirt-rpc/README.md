# @rebroid/libvirt-rpc

A TypeScript client for libvirt's RPC protocol. It contains no Rebroid concepts and is licensed LGPL-2.1-or-later, like libvirt. It runs on Node.js 20 or newer.

## Usage

```ts
import { connectUnix, ErrorNumber, LibvirtError } from "@rebroid/libvirt-rpc";

const client = await connectUnix("/run/libvirt/libvirt-sock", {
  uri: "qemu:///system",
  readOnly: false,
  keepalive: { interval: 5_000, count: 5 },
});
const { domains } = await client.connectListAllDomains({
  needResults: 1,
  flags: 0,
});
client.libVersion; // e.g. 12010000 for 12.10.0
client.closed; // resolves with the ConnectionClosedError that ended the connection
await client.close();
```

`connect(duplex, options)` runs the same handshake over any connected `Duplex`. The handshake follows libvirt's remote driver: `AUTH_LIST`, `AUTH_POLKIT` when offered, the keepalive feature probe, `CONNECT_OPEN` and `CONNECT_GET_LIB_VERSION`. SASL is not implemented; a daemon that offers only SASL fails with `AuthenticationNotSupportedError`.

Transports:

- `connectUnix(path, options)` opens a local daemon socket, such as `/run/libvirt/libvirt-sock`.
- `connectTls({ host, port, ca, cert, key, ...tls }, options)` connects to `listen_tls` (port 16514 by default) with a client certificate. The target takes Node's TLS options; `servername` defaults to `host` when that is a name. For an IP address host it is left unset and the daemon's certificate must list the address as a subject alternative name. TCP keepalive probes are on, so a vanished daemon ends the connection eventually. An empty host, a host with whitespace or a port outside 1-65535 rejects with a `RangeError`.
- `connectSsh({ host, port, username, privateKey, passphrase, hostKey, socketPath }, options)`, from `@rebroid/libvirt-rpc/ssh`, connects over SSH with the `ssh2` library, as `qemu+ssh://` does. `ssh2` is an optional peer dependency: install it to use this entry point. The main entry never loads it, and its `SshHostKeyMismatchError` and `SshAuthenticationError` are exported from both entries. The remote host runs `virt-ssh-helper <uri>` (`-r` when read-only) or, without it, `nc -U <socketPath>` (default `/var/run/libvirt/libvirt-sock`, or `libvirt-sock-ro` when read-only). Only the given key is used; nothing is read from `~/.ssh` or an SSH agent. `hostKey` is required and pins the server's key, as a `SHA256:...` fingerprint or an OpenSSH public key line. A public key line limits the handshake to that key's algorithm; a fingerprint names none, so a server presenting another key type costs one extra connection per type before the match. There is no way to skip host key checking: a different key fails with `SshHostKeyMismatchError` before authentication, and its `fingerprint` is the presented key's, for an operator to confirm. A rejected key fails with `SshAuthenticationError`. The connection turns Nagle's algorithm off (`ssh2` writes a packet in pieces, which would otherwise wait out the server's delayed ACK on every call) and offers `zlib@openssh.com` compression, which the XML and parameter lists of libvirt replies take well. SSH keepalive probes (30 s, 3 misses) end a connection whose host vanished. Other SSH failures and a remote command that exits fail with `ConnectionClosedError`, whose message carries the exit status and the end of the command's stderr. Closing the client closes the SSH connection, and losing it ends the client with `ConnectionClosedError`.
- `openSshSession({ host, port, username, privateKey, passphrase, hostKey }, { timeout, signal })`, also from `@rebroid/libvirt-rpc/ssh`, opens an SSH session that runs no command, with the host key pinning, algorithm selection, keepalive and errors of `connectSsh`. `session.openStreamLocal(socketPath, signal?)` opens a `direct-streamlocal@openssh.com` channel to a Unix socket on the host and resolves to a `Duplex` once the server has confirmed the channel, so writes can start at once and keep their order. A refusal rejects with `SshChannelRefusedError`, whose `reason` is the SSH reason code (1 administratively prohibited, 2 connect failed, 3 unknown channel type, 4 resource shortage; OpenSSH answers forwarding it refuses with 2, as it does for a socket it cannot connect to); the server's own text is dropped. Losing the session rejects an opening channel with `ConnectionClosedError`. An aborted `signal` rejects an opening channel with its reason and destroys an open one. `session.openTcp(host, port, signal?)` opens a `direct-tcpip` channel to a TCP port as the host sees it, and settles, fails and aborts in the same way, except that OpenSSH answers TCP forwarding it refuses with 1. The `Duplex` ends when the peer closes the channel or the session ends; destroying it closes the channel. `session.closed` resolves when the SSH connection has ended, however it ended, and `session.close()` closes every channel and the connection. The SSH session ends at once if the host stops answering keepalive probes. `socketPath` is not used.

  The host's OpenSSH must allow the channel: the key's `authorized_keys` options need `port-forwarding` when they include `restrict` (`restrict` alone turns off all forwarding, Unix sockets included, and `port-forwarding` turns TCP and Unix-socket forwarding back on together), a `permitopen` entry restricts Unix-socket channels too, and `sshd_config` must not set `AllowStreamLocalForwarding no` (it defaults to `yes`) or `DisableForwarding yes`. A forced `command` does not affect forwarding channels. The user also needs permission to connect to the socket itself.

Every connect function takes `options.timeout` (20 s by default, `Infinity` for none) and `options.signal`. They cover the whole attempt, from the transport's connect through the libvirt handshake. A timeout rejects with a `ConnectionClosedError` whose cause is a `TimeoutError`; an abort rejects with the signal's reason. Both close the transport. Neither limits the connection afterwards.

Protocol limits callers must plan for:

- **Abort only stops waiting.** libvirt has no call cancellation. An aborted call still runs on the daemon and counts against its limit per client, and its late reply is dropped. `callsAnswered(signal)` resolves once every call started with that signal was answered or its connection closed. Reconcile state afterwards.
- **The daemon limits concurrent calls per client** (`max_client_requests`, default 5). Keep slow calls off a connection that also carries events.
- **Streams have no flow control of their own.** A download pauses its whole connection while the reader is behind, so read streams are refused on a connection with pending calls, open streams or event subscriptions unless the call passes `allowSharedConnection: true`. Use `openDedicatedStream` instead.

## Procedures

The client has one method per procedure in `scripts/allowlist.txt`, named after the procedure (`REMOTE_PROC_DOMAIN_GET_XML_DESC` is `domainGetXmlDesc`) and taking libvirt's own arguments. Each method's comment names the public libvirt function and the release that introduced it; `remoteProcedures.<method>.since` holds the same version for gating a call on `client.libVersion`. A generated method says only that the protocol has the call: the driver and the host decide whether it works.

For hardware discovery, call `connectListAllNodeDevices` and `nodeDeviceGetXmlDesc`. To change a single device, use `domainAttachDeviceFlags`, `domainUpdateDeviceFlags`, `domainDetachDeviceFlags` or `domainDetachDeviceAlias`. Choose the live or persistent configuration with `DomainDeviceModifyFlags` where supported. The generated API also covers vCPU and emulator affinity, memory statistics, I/O threads, disk information and resizing. Check host and guest support before changing live hardware.

The other groups:

- **Compatibility**: `connectGetDomainCapabilities`, `connectGetCpuModelNames`, `connectCompareHypervisorCpu`, `connectBaselineHypervisorCpu`, `connectGetMaxVcpus`, `connectGetSysinfo`, `connectGetStoragePoolCapabilities`, and `domainIsUpdated`, which tells whether the stored definition changed since the domain started.
- **Health**: `domainGetMessages`, `domainGetControlInfo`, `domainGetDiskErrors`, `domainGetJobStats`, `domainAbortJob` and `domainAbortJobFlags`, `domainSetBlockThreshold`.
- **Placement**: `nodeGetCpuMap`, `nodeGetFreeMemory`, `nodeGetCellsFreeMemory`, `nodeGetFreePages`, `domainGetVcpus`, `domainSetIothreadParams`, and the scheduler, NUMA and memory parameters.
- **Limits**: `domainGetBlockIoTune` and `domainSetBlockIoTune`, `domainGetInterfaceParameters` and `domainSetInterfaceParameters`.
- **Guest information**: `domainGetGuestInfo`, `domainInterfaceAddresses`, `domainGetFsinfo`, `domainGetHostname`, `domainGetTime`, `domainAgentSetResponseTimeout`, `networkGetDhcpLeases`. Most need the guest agent and fail with `ErrorNumber.ERR_AGENT_UNRESPONSIVE` or `ERR_ARGUMENT_UNSUPPORTED` without it. An agent call waits for the guest, so bound it with `domainAgentSetResponseTimeout`.
- **Backup**: `domainBackupBegin`, `domainBackupGetXmlDesc`, the `domainCheckpoint*` calls and `domainListAllCheckpoints`, `domainFsfreeze` and `domainFsthaw`.
- **Block jobs**: `domainBlockCopy`, `domainBlockPull`, `domainBlockRebase`, `domainBlockCommit`, `domainGetBlockJobInfo`, `domainBlockJobAbort`, `domainBlockJobSetSpeed`.
- **Networks**: `networkUpdate`, the `networkPort*` calls and `networkListAllPorts`, the `nwfilter*` and `nwfilterBinding*` calls with their listings.
- **Migration**: `domainMigratePerform3Params` and the maximum downtime and speed calls.
- **Confidential guests**: `nodeGetSevInfo`, `domainGetLaunchSecurityInfo`.

Where the wire contract differs from the public function, the method's comment says how:

- **Count first.** `domainGetBlockIoTune`, `domainGetInterfaceParameters`, `domainGetMemoryParameters` and `domainGetNumaParameters` take two calls: `nparams: 0` returns the count, and a second call with that count returns the parameters. `domainGetSchedulerParametersFlags` takes its count from `domainGetSchedulerType`.
- **Listings** take `needResults`: 0 returns only the count in `ret`.
- **CPU maps** (`nodeGetCpuMap`, `domainGetVcpus`, the pinning calls) are bitmaps with host CPU N at bit N, least significant bit first.
- **Migration** through `domainMigratePerform3Params` alone is peer-to-peer: the source daemon connects to the destination itself, and the call returns when the migration ends.

Calls that run for the length of a job (migration, `domainFsfreeze` on a busy guest, a synchronous `domainBlockJobAbort`) hold one of the daemon's per-client call slots until they return. Run them on a connection of their own.

## Streams

Stream procedures resolve to `{ ret, stream }`: a `Writable` for `storageVolUpload`, a `Readable` for `storageVolDownload` and a `Duplex` for `domainOpenConsole`.

```ts
const { stream } = await openDedicatedStream(
  (options) => connectUnix(socketPath, options),
  { uri: "qemu:///system" },
  (client) =>
    client.storageVolUpload({ vol, offset: 0n, length: 0n, flags: 0 }),
);
await pipeline(createReadStream(isoPath), stream); // resolves after the daemon confirms the finish
```

- Uploads send chunks of at most 256 KiB and respect `write()` backpressure. `end()` completes after the daemon confirms the finish.
- Downloads end after the daemon's EOF and the finish handshake. While the `Readable` buffer is full, the connection stops reading the socket.
- The console carries data both ways and is allowed on a shared connection. Its output is buffered until read; more than 4 MiB unread destroys the stream with a `StreamOverflowError` and aborts it on the daemon. It ends both ways after `end()` or when the guest side hangs up.
- `destroy()` aborts the stream on the daemon. A daemon-side failure destroys the stream with a `LibvirtError`, and connection loss with the connection's `ConnectionClosedError`.
- `openDedicatedStream(open, options, start)` opens a connection with `open(options)`, starts one stream procedure on it and closes the connection when the stream closes. Unless `options` set `keepalive`, the connection does not opt in to keepalive, so the daemon never pings it and does not drop a download whose reader pauses for long.
- While a download's reader is behind, the client suspends its own keepalive check on that connection, since the daemon's answers cannot arrive while the socket is paused, and keeps sending pings so the daemon sees a live client and does not drop the connection (`keepalive_interval` × `keepalive_count`, 30 s by default). `client.close()` waits only about two seconds for the daemon to answer `CONNECT_CLOSE` before it releases the transport.

Errors: `LibvirtError` carries every `remote_error` field (`code` is an `ErrorNumber`, `domain` an `ErrorDomain`); `UnknownProcedureError` marks a procedure an older daemon does not know. When the connection ends, every pending call and `closed` get one `ConnectionClosedError` whose `reason` is `socket-closed`, `keepalive-timeout`, `protocol-violation` (with a `ProtocolError` cause) or `local-close`.

## Diagnostics

`logger` receives protocol-level diagnostics (`{ level, message }`), such as dropped late replies and protocol violations. `trace: true` also logs every packet's header at `debug`: direction, program, procedure, type, serial, status and length. Tracing is off by default and never logs payloads, so stream data and call arguments stay out of logs.

## Events

```ts
const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
  dom,
  signal,
});
for await (const { dom, event, detail } of events) {
  /* ... */
}
```

`domainEvents`, `networkEvents`, `storagePoolEvents` and `nodeDeviceEvents` resolve once the daemon has registered the callback, so nothing sent after that is missed; events wait in the subscription until `next()`. The optional `dom`, `net`, `pool` or `dev` filter limits events to one object; a node device is matched by name, the others by UUID. Subscriptions on one connection with the same event ID and filter share one daemon callback; the last one to end deregisters it. Leaving the loop, calling `return()` or aborting `signal` ends a subscription. Each buffers up to `bufferSize` events (default 1000); one more ends it with `EventOverflowError` after the buffered events, so subscribe again and reconcile. Connection loss ends every subscription with the connection's `ConnectionClosedError`; re-registering after a reconnect is the caller's job. Events for procedures or callbacks the client does not know are ignored. Subscribers share event objects: do not mutate them.

The event ID types list what each family supports. For domains (`SupportedDomainEventID`) that is `LIFECYCLE`, `REBOOT`, `WATCHDOG`, `IO_ERROR_REASON`, `CONTROL_ERROR`, `DISK_CHANGE`, `TRAY_CHANGE`, `PMWAKEUP`, `PMSUSPEND`, `PMSUSPEND_DISK`, `BALLOON_CHANGE`, `DEVICE_ADDED`, `DEVICE_REMOVED`, `DEVICE_REMOVAL_FAILED`, `BLOCK_JOB_2`, `BLOCK_THRESHOLD`, `TUNABLE`, `AGENT_LIFECYCLE`, `MIGRATION_ITERATION`, `JOB_COMPLETED`, `METADATA_CHANGE`, `MEMORY_FAILURE`, `MEMORY_DEVICE_SIZE_CHANGE` and `NIC_MAC_CHANGE`. Any other ID rejects with a `RangeError`. An event has the fields of libvirt's message without the callback ID; the three power management events also carry `reason`.

Each subscription keeps the daemon's order, but separate subscriptions are read independently, so events that arrive together come out of them interleaved. `eventSequence(event)` returns an event's arrival position on its connection, counted across all subscriptions; sort by it to restore the daemon's order.

## Package layout

- `pnpm build` empties `dist/` and compiles only the library into it (`tsconfig.build.json`). Specs, `src/testing/` and `src/integration/` stay out.
- The tests, the fixture recorder and the integration suite compile to `test-dist/` (`tsconfig.json`). `pnpm test`, `record` and `test:integration` compile them first.
- The `@rebroid/source` export condition points the workspace at `src/` for type checks and Jest. `publishConfig.exports` drops it, so a packed or published copy resolves only `dist/`.
- `pnpm pack:check` builds, packs the package as `pnpm publish` would, and fails if the tarball ships specs, test helpers, sources, fixtures or scripts, misses an export target, or keeps a `workspace:` or `catalog:` version. The root `pnpm libvirt-rpc:check` runs it.
- The package stays `private` until a publishing policy is approved (`pnpm packages:check` enforces it). Open before a first release:
  - A public name, a changelog and a release process with npm provenance, including how a libvirt update maps to a version.
  - Optional `flags` (default 0) and `needResults` (default 1) in call arguments. Changing them later breaks callers.
  - Narrower exports: only argument, result and handle types from `generated/protocol`, and `LibvirtClient` as a type, because its constructor takes an internal connection.
  - A limit on concurrent calls inside the client. Today each caller keeps its own.
  - A published fake daemon for consumers' tests. Today it is in `packages/libvirt-adapter/src/testing`.
  - SASL authentication, which libvirt's plain TCP listener uses by default.

## Fixtures

Connection tests replay sessions from `fixtures/*.fixture` against the client over a fake `Duplex` (`src/testing/fixture-replay.ts`). Each line is `tx <hex>` (a frame the client must write; serials may differ), `rx <hex>` (bytes the daemon sends), `@ <label>` (pause until the test resumes) or `close` (the daemon hangs up); `#` starts a comment. Recorded fixtures say so in their first line; the others are hand-built.

To record a scenario from a daemon (scenarios are listed in `src/testing/record-fixture.ts`):

```sh
pnpm --filter @rebroid/libvirt-rpc record <socket> <scenario> [output]
```

Most scenarios open `test:///default`; the stream scenarios open `qemu:///session` and need a started directory pool `rpc` with a raw volume `disk.img` (for example `virsh pool-define-as rpc dir --target <dir>`, `pool-start rpc`, `vol-create-as rpc disk.img 4096`). The recorder writes `fixtures/<scenario>.fixture` by default. A Homebrew session daemon works: start `libvirtd` with every `XDG_*_HOME` and `XDG_RUNTIME_DIR` pointed at a scratch directory and use `$XDG_RUNTIME_DIR/libvirt/libvirt-sock`.

The recorder also takes `tcp://<host>:<port>` for a daemon with `listen_tcp` and no authentication, such as the integration image below, and `--uri <uri>` to replace the scenario's URI (the image has no QEMU driver, so record stream scenarios there with `--uri storage:///system`).

## Daemon integration suite

`src/integration/*.integration.ts` drives the public client against a real libvirtd in a container. It is not part of `pnpm test`:

```sh
pnpm --filter @rebroid/libvirt-rpc test:integration                  # CONTAINER_ENGINE=podman on hosts without docker
pnpm --filter @rebroid/libvirt-rpc test:integration --remove-image
```

`scripts/integration.mts` builds `integration/Dockerfile` from the release in `libvirt-release.json` (the tarball's SHA-256 is checked inside the build) as `localhost/rebroid/libvirt-rpc-daemon:<version>`, then runs the compiled suite. The image has the test driver, the storage driver with directory pools, the remote driver and `virsh`, and needs no KVM. Each suite file starts its own container, publishes libvirtd's TCP (no authentication) and TLS listeners on 127.0.0.1, copies in throwaway certificates and removes the container afterwards. The image is kept for the next run unless `--remove-image` is passed. CI runs the suite in the `libvirt-rpc-integration` job.

## Generated code

`src/generated/` is generated from libvirt's protocol definitions (`remote_protocol.x`, `virnetprotocol.x`, `virkeepaliveprotocol.x`) and API description (`libvirt-api.xml`). libvirt's files are not committed. `libvirt-release.json` pins the release tarball by version, URL and SHA-256.

```sh
pnpm --filter @rebroid/libvirt-rpc generate         # write src/generated/
pnpm --filter @rebroid/libvirt-rpc generate:check   # fail if src/generated/ is out of date
```

The script downloads the tarball once, verifies its checksum and keeps it, the extracted sources and the built `libvirt-api.xml` in the git-ignored `.cache/`. It needs `tar` with xz support and `python3`, which runs libvirt's own `scripts/apibuild.py` because release tarballs do not ship `libvirt-api.xml`.

- **Add a procedure**: add its `REMOTE_PROC_*` name to `scripts/allowlist.txt` and regenerate. The generator fails on names the protocol does not define and on procedures whose introducing libvirt version it cannot find; the allowlist header explains the `since=` override.
- **Update libvirt**: see [Updating libvirt](#updating-libvirt).

## Updating libvirt

The [libvirt update workflow](../../.github/workflows/libvirt-update.yml) runs weekly and on demand (Actions, "libvirt update", with an optional version and a dry-run switch). It:

1. finds the newest stable release on <https://download.libvirt.org/> (release candidates are skipped) and stops if it is not newer than the pin or a branch or pull request for it exists;
2. downloads the tarball and its `.asc` and verifies the signature with `gpg` against `libvirt-signing-keys.asc` in a throwaway `GNUPGHOME`; the signing key's fingerprint must also be listed in `LIBVIRT_SIGNING_KEYS` in `scripts/libvirt-update.mts`;
3. pins the release, then fails for manual review if any allowlisted procedure or the message envelope encodes differently from the previous release (procedure numbers, stream kind, argument, result and message types with their bounds);
4. regenerates `src/generated/`, runs the typecheck and package tests, builds the daemon image from the new release and runs the integration suite;
5. on the default branch, unless it is a dry run, pushes `deps/libvirt-v<version>` and opens a pull request, then starts the checks on it. Nothing merges automatically.

The same steps run locally:

```sh
node scripts/libvirt-update.mts bump --dry-run                # find and verify the newest release, change nothing
node scripts/libvirt-update.mts bump [--version <x.y.z>]      # pin it; the verified tarball goes to .cache/
node scripts/libvirt-update.mts encoding-diff <old-pin.json>  # exit 1 when an allowlisted encoding changed
pnpm --filter @rebroid/libvirt-rpc generate
pnpm --filter @rebroid/libvirt-rpc test
pnpm --filter @rebroid/libvirt-rpc test:integration
```

Save the old `libvirt-release.json` before `bump` to compare encodings. When the encoding check fails, read the `.x` diff between the two releases for the listed procedures and decide whether the client or its callers need changes before pinning the release by hand.

**Signing key.** libvirt releases are signed by Jiří Denemark's key, fingerprint `453B 6531 0595 5628 5547 1199 CA68 BE80 1008 4C9C`. `libvirt-signing-keys.asc` is <https://download.libvirt.org/gpg_key.asc> as fetched on 2026-12-16; the fingerprint matches the one published under "Signing keys" on <https://libvirt.org/downloads.html>. The key expires on 2027-09-04, after which verification fails. When libvirt extends or replaces the key, fetch it again from both places, check the fingerprint on the downloads page, replace the file and update `LIBVIRT_SIGNING_KEYS`.

**CI caches.** The checks cache `.cache/` keyed by `libvirt-release.json`, and build the daemon image with a GitHub Actions layer cache whose build arguments come from the pin. `test:integration --no-build` runs the suite against an image already built under the expected tag.
