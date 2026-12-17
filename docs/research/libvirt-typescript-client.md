# A pure TypeScript libvirt client

Research for spike [01 libvirt access](issues/virtual-machines/issues/01-libvirt-access.md). Date: 2026-12-16. Sources: go-libvirt at `efbbdf5` (2026-10-07), libvirt at `6af20e6` (13.0.0 development, 2026-12-11), Homebrew libvirt 12.5.0 for the prototype.

## Summary

A pure TypeScript client of libvirt's RPC protocol is feasible and smaller than expected. A throwaway prototype of about 1,000 hand-written lines generates typed bindings for all 456 procedures of `remote_protocol.x`. It ran against a real daemon on the first attempt: it opened a connection, listed domains, read domain XML, received lifecycle events (including ones caused by `virsh`), mapped errors, aborted a call, answered keepalives, and moved 3 MiB through a storage volume upload and download stream. The generated code passes `tsc --strict` with `noUncheckedIndexedAccess` and `erasableSyntaxOnly`.

**Recommendation: build the TypeScript RPC client as a standalone workspace package (`packages/libvirt-rpc`), used by the orchestrator's `libvirt` module. Do not build the Go agent.** Reasons are in [Recommendation](#recommendation). Keep the Go agent as the fallback if Rebroid ever needs SASL (Kerberos) remote authentication or file-descriptor passing.

## 1. How go-libvirt is built

go-libvirt (DigitalOcean, Apache-2.0, ~1.1k stars, maintained, no tagged releases) is a pure Go client of libvirt's RPC protocol. No cgo, no libvirt library.

| Part | What it is | Size |
| --- | --- | --- |
| XDR | A fork of `davecgh/go-xdr` (`internal/go-xdr/xdr2`), reflection-based: struct fields are encoded in declaration order. | ~1.9k lines |
| Protocol generator | `internal/lvgen`: a goyacc grammar (`sunrpc.y`) and hand lexer over `remote_protocol.x` and `qemu_protocol.x` (not `lxc_protocol.x`). Emits Go structs, unions (`{D uint32; I interface{}}`), typedefs, and one method per procedure from `procedures.tmpl`. Reads `@readstream` and `@writestream` annotations from procedure comments. | ~1.3k lines + 800 generated parser |
| Constants generator | `scripts/gen-consts.sh` runs `c-for-go` over libvirt's public C headers (`libvirt.h`, `virterror.h`) to produce flag and enum types, plus `stringer` names. | config + 7.5k generated lines |
| Generated code | `remote_protocol.gen.go` (454 methods, 17.4k lines), `qemu_protocol.gen.go` (7 methods), constants. Last regenerated against libvirt 11.7.0 (September 2025). | ~26k lines |
| Hand-written | `socket/` (framing, header, `SendPacket`, `SendStream`), `rpc.go` (serials, callback map, event routing, stream loop, error decoding), `libvirt.go` (connect, auth, event subscriptions, convenience wrappers), `socket/dialers` (local, TLS, SSH via `x/crypto/ssh`), `connect_uri.go`, `libvirttest` (a mock daemon for tests). | ~3.7k lines |

Hand-written behaviour, in detail:

- **Connection setup**: dial, then `AUTH_LIST`; if polkit is offered, `AUTH_POLKIT`; then `CONNECT_OPEN` with the URI. The open arguments are hand-encoded with a `Padding [3]byte{1,0,0}` field standing in for the XDR "pointer present" boolean. That only works because libvirt's decoder treats any non-zero value as true.
- **Program and version**: hard-coded `REMOTE_PROGRAM` (`0x20008086`), `QEMU_PROGRAM`, version 1. No negotiation exists in the protocol.
- **Serials**: an atomic counter; a map from serial to a Go channel.
- **Keepalive**: not implemented. It never opts in, so the daemon never pings it, and go-libvirt cannot detect a hung daemon.
- **Events**: `Route()` decodes only the domain callback events it lists by hand (23 of them). Network, storage pool, node device and secret events are not routed. QEMU monitor events are routed separately.
- **Streams**: the generated method takes an `io.Reader` and/or `io.Writer` and blocks until the stream ends. There is no stream handle, no cancellation and no sparse-stream (hole) support. Recent commits fix deadlocks in this code (`requestStream`, event stream teardown), and open issues report more (#241, #191, #294 "stream data before the reply").
- **Errors**: `decodeError` decodes only the first fields of `remote_error` with another padding hack, and detects an unknown procedure by matching the message text "unknown procedure".
- **Workarounds**: `NetworkUpdateCompat` for libvirt's historical swap of `command` and `section` in `NETWORK_UPDATE`; a hand table mapping ~40 procedures to flag types.

Known limitations, from the code and its issue tracker: no `context.Context` (#182), no SASL (#221), no keepalive, no file-descriptor passing, no modular-daemon awareness (#171), API marked unstable and no releases (#293), generated code lags libvirt by a year unless you regenerate.

The lesson for us: the generator is the easy part. Every hard bug in go-libvirt is in the hand-written concurrency around streams and events. Node's single-threaded event loop removes that whole class of bug: one `data` handler dispatches every packet, with no locks.

## 2. The wire protocol

Defined in `src/rpc/virnetprotocol.x`, described in `docs/kbase/internals/rpc.rst`. A SunRPC-like, multiplexed protocol over any byte stream.

**Framing.** Each packet is a big-endian `u32` total length (including itself), then a 24-byte header, then the payload. Maximum packet 32 MiB (`VIR_NET_MESSAGE_MAX`), maximum string 4 MiB. Stream data packets are kept at or below 256 KiB (`VIR_NET_MESSAGE_LEGACY_PAYLOAD_MAX`).

**Header.** `prog` (u32), `vers` (u32), `proc` (s32), `type` (s32), `serial` (u32), `status` (s32).

| type | meaning |
| --- | --- |
| 0 CALL | client to server, XDR arguments |
| 1 REPLY | server to client, XDR return value (status OK) or `remote_error` (status ERROR) |
| 2 MESSAGE | asynchronous event (serial 0), or a keepalive |
| 3 STREAM | stream data or control for the call with the same serial |
| 4, 5 CALL/REPLY_WITH_FDS | a file-descriptor count, then the payload; the descriptors travel as `SCM_RIGHTS` |
| 6 STREAM_HOLE | a hole in a sparse stream (`hyper length`, `flags`) |

Status is OK (0), ERROR (1) or CONTINUE (2, streams only). Calls overlap: replies come back in any order, matched by serial.

**Programs.** `REMOTE_PROGRAM 0x20008086` (456 procedures in 13.0.0), `QEMU_PROGRAM 0x20008087` (monitor commands, agent commands, monitor events), `LXC_PROGRAM`, and `KEEPALIVE_PROGRAM 0x6b656570` (`"keep"`). The admin protocol (`admin_protocol.x`) uses a separate admin socket.

**Procedure conventions.** For `REMOTE_PROC_X_Y`, the arguments are `struct remote_x_y_args`, the return value `remote_x_y_ret`, and an event's payload `remote_x_y_msg`; a missing struct means no arguments or no return value. Libvirt's own `gendispatch.pl` relies on the same convention, so a generator can too. Comments carry `@readstream`, `@writestream`, `@sparseflag`, `@priority` and `@acl` annotations. List calls such as `CONNECT_LIST_ALL_DOMAINS` take `need_results` (pass 1 to get the objects, 0 to get only the count).

**Errors.** `remote_error`: `code`, `domain` (the subsystem), optional `message`, `level`, optional `str1..3`, `int1`, `int2` and two unused optional objects. Codes and domains are libvirt's `virErrorNumber` and `virErrorDomain`. Example from the prototype: `DOMAIN_LOOKUP_BY_NAME` on a missing name gives code 42 (`VIR_ERR_NO_DOMAIN`), domain 12; a procedure the daemon does not know gives code 39 (`VIR_ERR_RPC`), domain 7, "unknown procedure: N"; a driver without the API gives code 3 (`VIR_ERR_NO_SUPPORT`).

**Events.** Since libvirt 1.2.1, clients register with the `*_CALLBACK_REGISTER_ANY` procedures (domain, network, storage pool, node device, secret), passing an event ID and an optional object filter. The reply carries a `callbackID`; each event arrives as a MESSAGE whose `_msg` struct starts with that `callbackID`. Deregister with `*_DEREGISTER_ANY`. Events are per connection and cover changes made by any client (verified: suspending with `virsh` reached the prototype).

**Streams** (`DOMAIN_OPEN_CONSOLE`, `DOMAIN_OPEN_CHANNEL`, `STORAGE_VOL_UPLOAD`, `STORAGE_VOL_DOWNLOAD`, `DOMAIN_SCREENSHOT`, tunnelled migration):

1. The client sends the CALL; the server sends the REPLY. Stream packets reuse the call's serial and may follow the reply immediately, so the client must register the stream before sending the call (go-libvirt issue #294).
2. Data: STREAM + CONTINUE packets with raw bytes (no XDR), in either direction.
3. Read EOF from the server is a STREAM + CONTINUE packet with an empty payload. go-libvirt's comment calls this a protocol violation; it is the documented behaviour (`virNetServerProgramSendStreamData`).
4. Finish: the side that finished sending sends STREAM + OK; the server confirms with STREAM + OK. Abort: STREAM + ERROR (from the server, with a `remote_error` payload).
5. Console and channel streams are duplex although the `.x` file annotates them only as `@readstream`. go-libvirt special-cases `DomainOpenConsole`; our generator should do the same.

There is **no per-stream flow control**. The daemon sends the next chunk once the previous one has been written to the socket, so the only backpressure is TCP. A client that stops reading to slow a download also stalls every other reply and event on that connection, and keepalive pings with them. Bulk transfers therefore need their own connection.

**Cancellation.** There is no cancel message for calls. A client can stop waiting, but the daemon finishes the call. Streams can be aborted.

**Keepalive** (`virkeepaliveprotocol.x`). Opt-in: the daemon starts pinging only after the client calls `CONNECT_SUPPORTS_FEATURE` with `VIR_DRV_FEATURE_PROGRAM_KEEPALIVE` (10). Then the daemon sends PING (MESSAGE, serial 0) after `keepalive_interval` seconds of silence (default 5) and drops the client after `keepalive_count` (default 5) unanswered pings. The client answers PONG and may ping the daemon itself to detect a dead peer. Verified in the prototype: pings at 5 s and 10 s, pongs sent, connection kept.

**Which socket.**

| Daemon mode | Sockets (system) | Notes |
| --- | --- | --- |
| Monolithic `libvirtd` | `/run/libvirt/libvirt-sock`, `libvirt-sock-ro`, `libvirt-admin-sock` | One daemon, all drivers. |
| Modular (`virtqemud`, `virtnetworkd`, `virtstoraged`, ...) | `/run/libvirt/virtqemud-sock` (+`-ro`, `-admin`), one per daemon; `virtproxyd` serves `libvirt-sock` for old clients | The default on Fedora and RHEL 9+. |

A connection opened with `qemu:///system` on `virtqemud-sock` also serves network, storage, node device, secret and nwfilter APIs: `virtqemud` opens secondary connections to the other daemons itself (`remote_daemon_dispatch.c`). So one socket and one connection is enough in both modes. Default to `/run/libvirt/libvirt-sock` (present in both modes), allow `virtqemud-sock` to save a hop. The `-ro` socket allows read-only connections (`CONNECT_OPEN` flag 1).

**Authentication on the local socket.** Authentication is not part of the protocol messages beyond the `AUTH_*` procedures; the daemon decides from its config and the peer's credentials (`SO_PEERCRED`).

- `AUTH_LIST` must be called before `CONNECT_OPEN`. It returns `none`, `polkit` or `sasl`.
- With `auth_unix_rw = "polkit"` (default when built with polkit; socket mode 0666), the daemon asks polkit about the calling process. **A root peer bypasses polkit** (`AUTH_LIST` returns `none`). Rebroid's orchestrator container runs as root with the engine socket mounted, so mounting the libvirt socket works the same way. A rootless engine maps container root to a host user, which then needs a polkit rule (for example, distros' "members of group `libvirt`" rule).
- With `auth_unix_rw = "none"`, file permissions are the only check: `unix_sock_group` and `unix_sock_rw_perms` (for example group `libvirt`, mode 0770). The container needs that group (`group_add`).
- Either way, access to the read-write socket is root-equivalent, as ADR-0001 already says.

**SASL and TLS.** SASL matters for TCP (`auth_tcp = "sasl"`) or by choice on Unix sockets. It is a negotiation (`AUTH_SASL_INIT/START/STEP`) carrying Cyrus SASL mechanism data, and with GSSAPI or DIGEST-MD5 it can wrap every later packet for integrity and encryption. SCRAM-SHA-256 without a security layer could be written in TypeScript; GSSAPI (Kerberos) realistically could not. TLS (`qemu+tls://`, port 16514) is plain TLS with client certificates under the RPC stream: `node:tls` handles it, and authorization is by certificate DN on the server. Neither is needed for the spec's phases.

**Remote access over SSH.** `qemu+ssh://host/system` runs `ssh host virt-ssh-helper qemu:///system` (libvirt 6.8+, falling back to `nc -U <socket>`), and the RPC protocol flows over the SSH channel's stdio. go-libvirt instead uses SSH's Unix-socket forwarding (`direct-streamlocal`) to the remote socket, which needs `AllowStreamLocalForwarding` on the server. A TypeScript client only needs a `Duplex`: spawn the system `ssh` with the user's config and known hosts, or use the `ssh2` package's `exec`/`openssh_forwardOutStreamLocal`. Authentication on the remote side is the SSH user's socket access, as above. File-descriptor procedures cannot work over SSH (or TCP) in any client.

## 3. Stability

`remote_protocol.x` says: "The protocol is internal and may change at any time, without notice. Do not use it. Instead link to libvirt and use the remote driver."

In practice the wire format is append-only and has been since 2006:

- libvirt's remote driver must interoperate across versions in both directions (new client with old daemon, old client with new daemon), so existing procedures and structs cannot change.
- libvirt enforces this in its build: `src/remote_protocol-structs` is a checked-in dump of every struct's layout, and `scripts/check-remote-protocol.py` fails the build if a struct changes.
- New behaviour arrives as new procedures (`..._FLAGS`, `NETWORK_DEFINE_XML_FLAGS` in 7.7.0), new flags, and new typed parameters; procedure numbers are never reused.
- The one known historical break is the swapped `command` and `section` arguments of `NETWORK_UPDATE`, which libvirt fixed and advertises with `VIR_DRV_FEATURE_NETWORK_UPDATE_HAS_CORRECT_ORDER` (16).

How go-libvirt handles version skew: bindings are generated from one libvirt version. A procedure the daemon does not know returns the RPC error "unknown procedure", which go-libvirt maps to `ErrUnsupported` by text match. Procedures and events added after the generation are simply missing until someone regenerates. Unknown events are dropped.

For us: the risk that libvirt breaks the wire format is low and would break libvirt's own older clients first. Pin the `.x` files to a libvirt version, gate procedures newer than the oldest supported daemon on `CONNECT_GET_LIB_VERSION`, and treat code 39 + domain 7 on a call as "not supported by this daemon". The generator can annotate each procedure with the version that introduced its public API from `libvirt-api.xml` (see below), so the gate is data, not memory.

## 4. TypeScript design

### XDR codec

Write our own. It is ~200 lines (the prototype's `xdr.ts`): integers, `hyper` as `bigint`, doubles, booleans, fixed and variable opaque, strings with limits, and array length checks. Generated code calls these primitives directly, so no reflection is needed.

Existing packages do not fit: `@stellar/js-xdr` (maintained) brings its own XDR type DSL and a Ruby generator built for Stellar's dialect; `xdr` (npm) is unmaintained since 2022. Neither knows rpcgen's quirks: `char` and `short` are encoded as 4-byte integers (`char model[32]` is 32 integers, not 32 bytes), `unsigned` alone means `unsigned int`, and `%` lines are pass-through C.

### Generator

A build-time script, like the OpenAPI contract generation:

- **Inputs, vendored at a pinned libvirt version**: `remote_protocol.x` (and `qemu_protocol.x` if guest-agent commands are needed), plus `libvirt-api.xml` (installed by libvirt's development packages at `/usr/share/libvirt/api/`). `libvirt-api.xml` lists every enum value with its C type and introducing version (`virDomainShutdownFlagValues`, since 0.9.10) and every public function with its version. It replaces go-libvirt's `c-for-go` step and the hand table of external constants (`VIR_UUID_BUFLEN`, `VIR_TYPED_PARAM_*`, security buffer sizes).
- **Parser**: a small recursive-descent parser over the `.x` grammar (`const`, `enum`, `struct`, `union switch`, `typedef`, optional `*`, `[n]` and `<n>`), keeping the comment before each procedure for its annotations. The prototype's parser is ~200 lines and needed no grammar tool.
- **Output**: TypeScript types, encode and decode functions, a procedure table (`number -> {name, streams, since}`), an event decoder table, and one async method per procedure. Generate only what an allowlist of procedures (section 5) reaches, so the committed output stays reviewable (the full protocol is 12.4k lines); adding a procedure is one line plus a regenerate. Commit inputs and output; add an offline check that they match, like `pnpm openapi:check`.
- **Shape of a method**:

  ```ts
  domainGetXmlDesc(args: DomainGetXmlDescArgs, opts?: { signal?: AbortSignal }): Promise<DomainGetXmlDescRet>
  storageVolDownload(args: StorageVolDownloadArgs, opts?): Promise<{ ret: void; stream: LibvirtStream }>
  ```

  Unions become discriminated unions (`{ type: 1; value: number } | { type: 7; value: string }`), optional pointers `T | null`, `hyper` `bigint`, opaque `Uint8Array`. Field names keep libvirt's spelling, camel-cased only where they contain underscores (`need_results` to `needResults`, `callbackID` unchanged). No TypeScript `enum`s or parameter properties, so the output runs under Node's type stripping and `erasableSyntaxOnly`.

### Runtime

- **Connection**: takes any `Duplex` (Unix socket, TLS socket, SSH channel). Reads frames, validates length and header before decoding, and dispatches REPLY by serial, MESSAGE by program and procedure, STREAM by serial. Handshake: `CONNECT_SUPPORTS_FEATURE(keepalive)`, `AUTH_LIST`, `AUTH_POLKIT` if offered, `CONNECT_OPEN(uri, flags)`.
- **Abort**: an `AbortSignal` rejects the caller's promise and drops the late reply. Document that the daemon still completes the operation; the adapter must reconcile state afterwards (this matches Rebroid's "reconcile explicitly" rule).
- **Keepalive**: opt in, answer pings, ping after idle, and close with a typed error after the count is exceeded.
- **Connection loss**: reject every pending call and end every event iterator and stream with one `ConnectionClosedError`. Reconnection and re-registration of event callbacks belong to the adapter, which owns the long-lived subscriptions.
- **Events**: an async iterable per subscription, `for await (const ev of client.domainEvents(LIFECYCLE, { signal }))`. Registration must complete before the iterable is returned (the prototype registered lazily on first `next()`, which can miss early events). Break or abort deregisters. A single fan-out per connection per event ID lets several consumers share one registration.
- **Streams**: a Node `Duplex` (`Readable` for downloads, `Writable` for uploads). Writes respect `socket.write()`'s return value and chunk at 256 KiB; `end()` sends the finish handshake and resolves after the daemon's confirmation; `destroy()` sends an abort. For reads, use a dedicated connection per bulk stream so the client can pause the socket for backpressure without stalling other calls. Console streams are small and can share the main connection.
- **Errors**: `LibvirtError { code, domain, level, message, str1..3, int1, int2 }`, decoded with the generated `remote_error` decoder. The adapter maps codes to Rebroid failure codes (for example `NO_DOMAIN`, `NO_NETWORK`, `NO_STORAGE_POOL`, `NO_STORAGE_VOL` to not found; `OPERATION_INVALID` to conflict; `OPERATION_DENIED`, `AUTH_FAILED` to forbidden; `NO_SUPPORT` and unknown procedure to unsupported; `OPERATION_TIMEOUT` and `AGENT_UNRESPONSIVE` to unavailable), and keeps raw messages out of public results and logs, as AGENTS.md requires.
- **Typed parameters** (`CONNECT_GET_ALL_DOMAIN_STATS`, block and memory parameters) decode generically to `{field, value}` lists; the adapter turns the keys it needs into typed objects.
- **Numbers**: `hyper` values are `bigint`. Convert at the adapter boundary (bytes and KiB fit in `number` up to 8 PiB), because `bigint` does not survive JSON.

### XML

The client treats libvirt XML as an opaque `string` in both directions, as the protocol does. Parsing belongs in the adapter: read-only views parse what they show, and edits follow the element-ownership rules from spike 03 (change owned elements, keep everything else, including `<metadata>` from virt-manager). Rebroid's own metadata can live in a namespaced `<metadata>` element, set and read with `DOMAIN_SET_METADATA` and `DOMAIN_GET_METADATA`.

### Placement: a standalone package

The client is a general libvirt library with nothing Rebroid-specific in it, so it lives in its own workspace package, `packages/libvirt-rpc` (working name `@rebroid/libvirt-rpc`). The orchestrator's `libvirt` module is its only consumer and adapts it to Rebroid.

**The package** (protocol only, no Rebroid concepts):

```text
packages/libvirt-rpc/
  protocol/          vendored remote_protocol.x, qemu_protocol.x, libvirt-api.xml, libvirt version, LGPL notice
  scripts/generate.ts (+ an offline check that generated/ matches protocol/)
  src/
    xdr.ts           codec
    connection.ts    framing, serials, handshake, abort, keepalive, close handling
    stream.ts        Node Duplex over RPC streams
    events.ts        callback registration, async iterables
    errors.ts        LibvirtError, error number and domain constants
    transports/      unix.ts, tls.ts, ssh.ts (spawned ssh + virt-ssh-helper)
    generated/       types, codecs, procedure and event tables (committed)
    index.ts         connect(), LibvirtClient, generated procedures
  test/fixtures/     recorded packet sessions
```

Rules that keep it standalone:

- Depends only on Node built-ins (`ssh2`, if used for SSH, as an optional dependency). No NestJS, no Rebroid logging, config, failure codes or feature flags. It accepts a logger callback at most.
- Speaks libvirt's vocabulary (domain, `virErrorNumber`, flags), not Rebroid's (**Virtual machine**, failure codes). Translation happens in the orchestrator adapter.
- Owns its tests: codec and generator unit tests, the recorded-packet suite and the daemon integration job run from the package, independent of the apps.
- Public surface through an `exports` map, the same way as `@rebroid/core`: the `@rebroid/source` condition for type checks and tests, compiled `dist` for builds and images.
- Versioned against libvirt: `protocol/VERSION` names the libvirt release the files came from; regenerating is a reviewed change.

**The orchestrator side:**

```text
apps/orchestrator/src/libvirt/
  contracts/         capability interfaces (inventory, lifecycle, events, volumes, ...) bound with useExisting
  libvirt.module.ts  connection lifecycle, reconnect and event re-registration, daemon version gating
  adapters/          implement the contracts over @rebroid/libvirt-rpc; error mapping to failure codes; XML ownership rules
```

`virtual-machines` code depends only on `libvirt/contracts`, as device code depends on `docker/contracts`. Nothing else imports the package directly.

**Rule.** AGENTS.md (Code placement) and CONTRIBUTING.md (Shared code) now allow standalone protocol libraries as their own packages under `packages/`, with one consumer, no Rebroid concepts, and a licence that follows their upstream.

**Licence: LGPL-2.1-or-later** (decided). The package is generated from libvirt's LGPL protocol definitions, so it uses libvirt's own licence, as libvirt-python does. Rebroid's AGPL-3.0 code can use it.

### Testing

- **Unit**: XDR round trips and limits; generator snapshot tests on small `.x` snippets (unions, optional, fixed `char` arrays).
- **Recorded-packet fixtures**: record frames from a real daemon (the prototype's recorder writes `tx|rx <hex>` lines), commit them per scenario (handshake, list, error, event, upload, download, abort, keepalive), and replay them against a fake `Duplex` that checks the client's bytes and feeds the daemon's. This covers framing, serial matching, out-of-order replies, stream EOF and errors without a daemon, and catches codec regressions exactly.
- **Integration against a real daemon**: a Linux CI job (or a `compose.test.yaml` service) that runs libvirt in a container without KVM. `test:///default`, opened through the daemon, gives domains, networks, pools, snapshots and events; `qemu:///session` (or system mode in a container) with a directory pool gives real volume streams. One opt-in job on a KVM-capable runner can boot a tiny guest for console and lifecycle.

## 5. Procedures Rebroid needs for phases 2, 3, 5 and 6

All names exist in `remote_protocol.x` (numbers in brackets). Events arrive as MESSAGE procedures.

**Connection and health (phase 2)**: `CONNECT_SUPPORTS_FEATURE` [60], `AUTH_LIST` [66], `AUTH_POLKIT` [70], `CONNECT_OPEN` [1], `CONNECT_CLOSE` [2], `CONNECT_GET_LIB_VERSION` [157], `CONNECT_GET_VERSION` [4], `CONNECT_GET_TYPE` [3], `CONNECT_GET_HOSTNAME` [59], `CONNECT_GET_CAPABILITIES` [7], `CONNECT_GET_DOMAIN_CAPABILITIES` [342], `NODE_GET_INFO` [6]; keepalive PING and PONG.

**Inventory (phase 2)**: `CONNECT_LIST_ALL_DOMAINS` [273], `DOMAIN_LOOKUP_BY_UUID` [24], `DOMAIN_LOOKUP_BY_NAME` [23], `DOMAIN_GET_STATE` [212], `DOMAIN_GET_INFO` [16], `DOMAIN_GET_XML_DESC` [14], `DOMAIN_GET_AUTOSTART` [15], `DOMAIN_IS_PERSISTENT` [151], `CONNECT_GET_ALL_DOMAIN_STATS` [344], `DOMAIN_GET_METADATA` [265], `CONNECT_LIST_ALL_NETWORKS` [283], `NETWORK_LOOKUP_BY_UUID` [47], `NETWORK_GET_XML_DESC` [43], `NETWORK_IS_ACTIVE` [152], `NETWORK_GET_AUTOSTART` [44], `CONNECT_LIST_ALL_STORAGE_POOLS` [281], `STORAGE_POOL_LOOKUP_BY_UUID` [85], `STORAGE_POOL_GET_INFO` [87], `STORAGE_POOL_GET_XML_DESC` [88], `STORAGE_POOL_GET_AUTOSTART` [89], `STORAGE_POOL_LIST_ALL_VOLUMES` [282], `STORAGE_VOL_LOOKUP_BY_KEY` [96], `STORAGE_VOL_LOOKUP_BY_PATH` [97], `STORAGE_VOL_GET_INFO_FLAGS` [378], `STORAGE_VOL_GET_XML_DESC` [99].

**Events (phases 2, 3, 5 and 6)**: `CONNECT_DOMAIN_EVENT_CALLBACK_REGISTER_ANY` [316] and `_DEREGISTER_ANY` [317] with `DOMAIN_EVENT_CALLBACK_LIFECYCLE` [318], `_REBOOT` [319], `_DEVICE_ADDED` [354], `_DEVICE_REMOVED` [333], `_DEVICE_REMOVAL_FAILED` [367], `_TRAY_CHANGE` [328], `_AGENT_LIFECYCLE` [348], `_METADATA_CHANGE` [379], `_JOB_COMPLETED` [363], `DOMAIN_EVENT_BLOCK_JOB_2` [339]; `CONNECT_NETWORK_EVENT_REGISTER_ANY` [313], `_DEREGISTER_ANY` [314], `NETWORK_EVENT_LIFECYCLE` [315]; `CONNECT_STORAGE_POOL_EVENT_REGISTER_ANY` [368], `_DEREGISTER_ANY` [369], `STORAGE_POOL_EVENT_LIFECYCLE` [370], `STORAGE_POOL_EVENT_REFRESH` [373].

**Lifecycle and console (phase 3)**: `DOMAIN_CREATE_WITH_FLAGS` [196], `DOMAIN_SHUTDOWN_FLAGS` [258], `DOMAIN_DESTROY_FLAGS` [234], `DOMAIN_REBOOT` [27], `DOMAIN_RESET` [245], `DOMAIN_SUSPEND` [34], `DOMAIN_RESUME` [28], `DOMAIN_SET_AUTOSTART` [29], `DOMAIN_OPEN_CONSOLE` [201] (serial console, duplex stream). The graphical console does not go through this protocol: `DOMAIN_OPEN_GRAPHICS_FD` [343] passes a file descriptor, which Node's `net` cannot receive and which never works remotely. Use a VNC or SPICE listener from the domain XML (spike 02). `DOMAIN_SCREENSHOT` [211] (read stream) is needed for automations in phase 4, with `DOMAIN_SEND_KEY`.

**Create and edit (phase 5)**: `DOMAIN_DEFINE_XML_FLAGS` [350], `DOMAIN_UNDEFINE_FLAGS` [231], `DOMAIN_SET_VCPUS_FLAGS` [199], `DOMAIN_SET_MEMORY_FLAGS` [204], `DOMAIN_UPDATE_DEVICE_FLAGS` [174], `DOMAIN_SET_METADATA` [264], `STORAGE_VOL_CREATE_XML` [93], `STORAGE_VOL_CREATE_XML_FROM` [125], `STORAGE_VOL_UPLOAD` [208] (ISO and cloud-image library, cloud-init seed), `STORAGE_VOL_DELETE` [94].

**Networks, storage, snapshots, hotplug (phase 6)**: `NETWORK_DEFINE_XML_FLAGS` [432] (7.7.0+; fall back to `NETWORK_DEFINE_XML` [41]), `NETWORK_UNDEFINE` [49], `NETWORK_CREATE` [39], `NETWORK_DESTROY` [42], `NETWORK_SET_AUTOSTART` [48], `NETWORK_UPDATE` [291] (static leases; check feature 16 for argument order), `NETWORK_GET_DHCP_LEASES` [341]; `STORAGE_POOL_DEFINE_XML` [77], `STORAGE_POOL_BUILD` [79], `STORAGE_POOL_CREATE` [78], `STORAGE_POOL_DESTROY` [80], `STORAGE_POOL_UNDEFINE` [82], `STORAGE_POOL_REFRESH` [83], `STORAGE_POOL_SET_AUTOSTART` [90], `STORAGE_VOL_RESIZE` [260], `STORAGE_VOL_DOWNLOAD` [209]; `DOMAIN_SNAPSHOT_CREATE_XML` [185], `DOMAIN_LIST_ALL_SNAPSHOTS` [274], `DOMAIN_SNAPSHOT_LOOKUP_BY_NAME` [189], `DOMAIN_SNAPSHOT_GET_XML_DESC` [186], `DOMAIN_SNAPSHOT_GET_PARENT` [244], `DOMAIN_SNAPSHOT_LIST_ALL_CHILDREN` [275], `DOMAIN_SNAPSHOT_CURRENT` [191], `DOMAIN_SNAPSHOT_IS_CURRENT` [271], `DOMAIN_REVERT_TO_SNAPSHOT` [192], `DOMAIN_SNAPSHOT_DELETE` [193]; `DOMAIN_ATTACH_DEVICE_FLAGS` [160], `DOMAIN_DETACH_DEVICE_FLAGS` [161], `DOMAIN_DETACH_DEVICE_ALIAS` [392]; jobs: `DOMAIN_GET_JOB_INFO` [163], `DOMAIN_ABORT_JOB` [164], `DOMAIN_BLOCK_JOB_ABORT` [237].

**Useful for phase 7 (Windows)**: `DOMAIN_INTERFACE_ADDRESSES` [353] and `DOMAIN_GET_GUEST_INFO` [418] (guest agent).

About 110 procedures and events in all, a quarter of the protocol. Only four use streams (console, upload, download, later screenshot); none needs file descriptors, SASL or the QEMU program.

## 6. Prototype

Code: [libvirt-typescript-client-prototype/](libvirt-typescript-client-prototype/README.md) (also in the session scratchpad).

**Setup.** No Linux host with KVM was available. This Mac has Homebrew libvirt 12.5.0 (no QEMU). I started a session `libvirtd` with all XDG directories in a scratch folder, so it touched no user state. Through its socket, `test:///default` is opened inside the daemon (real RPC, real events), and `qemu:///session` provides the storage driver with a directory pool.

**Built** (~1,020 hand-written lines): `xdr.ts` (198), `gen.ts` (418: lexer, parser, emitter), `client.ts` (411: framing, serials, abort, errors, keepalive, auth, events, streams). The generator turns the 7,167-line `remote_protocol.x` into 12,437 lines covering all 456 procedures in about 100 ms; `tsc --strict` checks it in about a second.

**Results.**

| Step | Result |
| --- | --- |
| Handshake: keepalive feature, `AUTH_LIST` (none), `CONNECT_OPEN` | OK |
| `CONNECT_LIST_ALL_DOMAINS`, `DOMAIN_GET_XML_DESC` | domain `test`, 1,034 characters of XML |
| Lifecycle events via callback registration | suspended (3) and resumed (4), from our own calls and from `virsh` |
| Error mapping | `LibvirtError` code 42, domain 12, "Domain not found" |
| Abort an in-flight call | caller rejected; late reply dropped; connection still usable |
| Keepalive | daemon pings at 5 s and 10 s, client pongs, connection kept |
| Unknown procedure | code 39, domain 7, "unknown procedure: 9999" |
| `STORAGE_VOL_UPLOAD` and `STORAGE_VOL_DOWNLOAD` of 3 MiB | bytes match; download arrived in 13 chunks of up to 256 KiB |

Not exercised: polkit (macOS has none), SSH, the serial console (needs a QEMU guest), a real `qemu:///system` daemon on Linux. They are worth one more hour on a Linux host before phase 2, mainly the console stream and polkit from a container.

**What was hard.** Little, and nothing in the generator:

- rpcgen semantics that are not obvious from the grammar: `char` and `short` as 4-byte integers, `unsigned` alone, `%` lines, and ~11 constants that live in C headers (`libvirt-api.xml` covers them).
- Stream semantics are documented but easy to misread: register the stream before sending the call, the empty CONTINUE packet is EOF, and the client must answer with its own finish.
- No per-stream backpressure and no call cancellation. Both are protocol limits, not client limits, and shape the design (dedicated connections for bulk streams, reconcile after abort).
- Keepalive is opt-in and easy to forget, as go-libvirt shows.
- Node's type stripping rejects `enum` and constructor parameter properties, so the generated code must avoid them.
- Ergonomics: `bigint` for every `hyper`, and typed parameters need per-API decoding.

## 7. Effort and risks

### (a) The subset for phases 2, 3, 5 and 6

| Work | Estimate |
| --- | --- |
| XDR codec with tests | 1 day |
| Generator from `.x` and `libvirt-api.xml`, allowlist, offline check | 3 days |
| Connection runtime: framing, auth, keepalive, abort, close handling, events, streams with backpressure | 5 days |
| Recorded-packet fixture suite and a containerised libvirt integration job | 3 days |
| `libvirt` module: contracts, adapters, error mapping, reconnect and event re-registration, typed parameters | 4 days |
| SSH transport (`qemu+ssh`), when phase 2 asks for it | 2 days |
| **Total** | **about 3 to 4 weeks**, roughly the same as the Go agent below |

### (b) Full coverage

Generating every procedure costs nothing extra. Beyond the subset:

- QEMU and LXC programs: small (7 and 1 procedures), same runtime.
- Admin protocol: a second `.x` on a separate socket, same runtime.
- Sparse streams (STREAM_HOLE): small.
- TLS with client certificates: small, `node:tls`.
- SASL: SCRAM is feasible; GSSAPI with a security layer is not, without native code.
- File-descriptor procedures (`DOMAIN_OPEN_GRAPHICS_FD`, `DOMAIN_CREATE_WITH_FILES`, `DOMAIN_FD_ASSOCIATE`): impossible with Node's `net`; would need a native addon. Local-only anyway.
- Typed wrappers for every typed-parameter API and every flag enum: generated from `libvirt-api.xml`, then tested API by API. This, not the protocol, is where full coverage costs months.

### Compared with the Go agent

The Go agent (`libvirt.org/go/libvirt`) would be a new service next to the Compose stack, reached by the orchestrator over a Unix socket like the firewall agent.

| | TypeScript RPC client | Go agent with official bindings |
| --- | --- | --- |
| Moving parts | A workspace package, used in-process by the orchestrator | A new service, image, socket, health check, version skew between two processes |
| Build | Pure TypeScript | cgo against `libvirt.so`, so the image must carry libvirt client libraries; per-architecture builds (the repo already builds cgo Go for the display sidecar) |
| API to design | Contracts in the orchestrator only | An HTTP or gRPC API for ~110 operations, plus events (SSE or WebSocket) and three kinds of stream re-exposed over it, plus its TypeScript client |
| Semantics | Ours to get right: keepalive, streams, errors (tested above) | libvirt's own client: complete and maintained by libvirt |
| Auth and remote | none and polkit now; SSH via `ssh`/`ssh2`; TLS easy; SASL Kerberos no | Everything libvirt URIs support, including SASL and `qemu+ssh` (with ssh and keys inside the agent) |
| File descriptors | No | Yes, locally |
| Errors | Mapped once | libvirt to Go, Go to API, API to TypeScript |
| Failure isolation | A protocol bug can only break the client; there is no native code in the orchestrator | Crashes stay in the agent |
| Long-term risk | libvirt breaking its wire format (low; it would break its own old clients) | Keeping the agent API in step with feature work |

A third option, a Go agent built on go-libvirt, inherits go-libvirt's gaps (no keepalive, no network or pool events, no context, stream deadlocks) and still needs the agent API. It has no advantage over the TypeScript client.

### Risks of the TypeScript client

- **We own protocol correctness.** Mitigated by the fixture suite, the integration job, and the protocol being small and documented. go-libvirt's bug history is mostly goroutine and lock races that Node's event loop avoids.
- **Unstable by declaration.** Mitigated as in section 3: pin, gate by version, map "unknown procedure" to unsupported.
- **Head-of-line blocking** on a shared connection during bulk transfers. Mitigated by dedicated connections for uploads and downloads, and by keeping the event connection free of long calls. The daemon also limits concurrent calls per client (`max_client_requests`, default 5); calls beyond that queue in the daemon, so slow guest-agent calls should not share the event connection either.
- **No SASL Kerberos, no file descriptors.** Neither is in the spec. If one becomes necessary, the Go agent is the fallback for that path only.

## Recommendation

Build the TypeScript RPC client as a standalone package, `packages/libvirt-rpc`, generated from a vendored `remote_protocol.x` and `libvirt-api.xml`. The orchestrator's `libvirt` module adapts it behind `libvirt/contracts`. See [Placement](#placement-a-standalone-package) for the package rules, the AGENTS.md change it needs and the licence choice.

1. **It worked.** The prototype covers every behaviour phases 2, 3, 5 and 6 need against a real daemon, with about 1,000 lines and no surprises in the generator.
2. **Fewer moving parts.** No new service, image, socket, cgo build or second API surface to keep in step. Errors, abort, events and streams map straight to the orchestrator's existing patterns (contracts, `AbortSignal`, async iterables, Node streams).
3. **The hard parts are protocol limits, not language limits.** No per-stream backpressure and no call cancellation apply to the Go agent too; the agent would only move them behind another API.
4. **The protocol is stable in practice,** enforced by libvirt's own build, and go-libvirt shows a generated client can live for years.
5. **The Go agent only wins on SASL Kerberos and file-descriptor passing,** which the spec does not need.

Before phase 2, spend an hour on a Linux host with KVM to confirm the console stream and polkit from a container.

## Sources

- go-libvirt: <https://github.com/digitalocean/go-libvirt> (`rpc.go`, `libvirt.go`, `socket/`, `internal/lvgen/`, issues #182, #191, #221, #241, #293, #294).
- libvirt: `docs/kbase/internals/rpc.rst`, `src/rpc/virnetprotocol.x`, `src/rpc/virkeepaliveprotocol.x`, `src/remote/remote_protocol.x`, `src/remote/remote_daemon_dispatch.c` (auth list, polkit, secondary drivers, keepalive feature), `src/remote/remote_daemon_stream.c`, `src/rpc/virnetserverprogram.c`, `src/remote/libvirtd.conf.in`, `src/remote_protocol-structs`, `scripts/check-remote-protocol.py`, `docs/api_extension.rst`.
- `libvirt-api.xml` from Homebrew libvirt 12.5.0 (`share/libvirt/api/`).
