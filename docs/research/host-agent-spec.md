# Host agent, part one: design

A Rebroid **agent** runs on a libvirt host and makes the libvirt calls there. This is step 3 of [platform-redesign.md](platform-redesign.md). [ADR-0010](../adr/0010-host-agent.md) records the decision and its reasons.

A host has one of three kinds:

| Kind | Reached through | |
| --- | --- | --- |
| `local` | The socket of the machine Rebroid runs on | |
| `agent` | An agent that connects to the orchestrator | The default and the recommended way |
| `ssh` | libvirt over SSH | Not recommended, and the web says so. For hosts where no agent can run |

There is one adapter. Local and SSH hosts run it in the orchestrator, with another transport; an agent runs it next to its libvirtd. No operation is implemented twice.

Shorthand: `O/` = `apps/orchestrator/src/`, `VM/` = `O/virtual-machines/`, `W/` = `apps/web/src/`, `H/` = `W/features/virtual-machines/hosts/`, `AD/` = `packages/libvirt-adapter/src/`, `AP/` = `packages/agent-protocol/src/`, `AG/` = `apps/host-agent/src/`, `RPC/` = `packages/libvirt-rpc/src/`.

Items marked **[libvirt source]** were checked in the source of libvirt 8.0.0 and 12.10.0, not with a test.

```text
 orchestrator                                                 libvirt host
 VM/ ── ports ── O/libvirt (routes by hostId)
                   ├─ local host ─ createLocalLibvirt ─ libvirtd (embedded, same code)
                   ├─ SSH host ─── createSshLibvirt ─── ssh2 ─────────────────────────► sshd ─ libvirtd
                   └─ agent host ─ createRemoteLibvirt
                                     │ AgentAccess
                      O/host-agents ─ createAgentLink ◄═ TLS 1.3 ═══════ runAgent ─ AG/ ─ createLocalLibvirt ─ libvirtd
                                          HTTP/2 client ──────────────► HTTP/2 server
```

## A. Packages and apps

| Unit | Name | Holds | Tests |
| --- | --- | --- | --- |
| `packages/libvirt-adapter` | `@rebroid/libvirt-adapter` | The adapter, its contracts, the operation table, the remote implementation | jest + ts-jest |
| `packages/agent-protocol` | `@rebroid/agent-protocol` | TLS, enrolment, HTTP/2 glue, X.509 writer, limits. Nothing about libvirt | `node --test` |
| `apps/host-agent` | `rebroid-host-agent` | Process life, configuration, identity file | `node --test` |
| `O/libvirt` | (Nest module) | Host records, SSH keys and pins, persistence, Prometheus metrics, port routing | jest |
| `O/host-agents` | (Nest module) | Authority and agent identity storage, listener life | jest |

The first three are private, `AGPL-3.0-or-later`, CommonJS, and use the `@rebroid/source` export condition as `packages/rfb` does. They added no third-party dependency. `agent-protocol` needs `zod`. `libvirt-adapter` needs `@rebroid/libvirt-rpc`, `@rebroid/rfb`, `@rebroid/agent-protocol`, `@xmldom/xmldom`, `p-limit`, `saxes` and `zod`, and `ssh2` as an optional peer dependency that only the orchestrator installs. `host-agent` needs both packages, `@rebroid/core` and `zod`. Neither package nor the agent uses NestJS.

### Exports

- `@rebroid/libvirt-adapter/contracts`: the ports, their types and errors, and the three functions of `console-socket-dirs.ts`. This entry loads no adapter code. It is all that `VM/` and `O/config` may import.
- `@rebroid/libvirt-adapter`: `createLocalLibvirt`, `createRemoteLibvirt`, `libvirtAgentService`, `libvirtOperations`, `routedLibvirtPorts`, `NetworkConfigXmlCodec`, `useAdapterLog`, and the types `LibvirtHost`, `LibvirtPorts`, `HostMetricsSink`.
- `@rebroid/libvirt-adapter/ssh`: `createSshLibvirt` with the SSH transport and the console sockets over SSH, the authorized key line and the suggested `sshd_config`. Those two are here because the adapter's integration suite checks them against a real sshd.
- `@rebroid/libvirt-adapter/testing`: `InMemoryLibvirt`, the contract suites and the harnesses of the integration suites. Specs only.
- `@rebroid/agent-protocol`: one entry point.

The adapter's root, its `/contracts` and the agent never load `ssh2` or anything from an `/ssh` entry. An import rule keeps it so.

### What is where

- The adapter holds everything that calls libvirt or reads its XML. It uses no NestJS: `createLocalLibvirt` and `createSshLibvirt` build every service, both through `direct-libvirt.ts`, and one instance serves exactly one host.
- `O/libvirt` keeps the host records, `contracts/libvirt-hosts.port.ts`, `contracts/ssh-host.ts`, the Nest module, the keys and pins of SSH hosts (`hosts/{ssh-host-keys,host-private-keys,host-key-pins}.ts`) and `metrics/libvirt-metrics.ts`, the Prometheus class behind the adapter's `HostMetricsSink`.
- `AD/log.ts`: `adapterLogger(name)` writes to the one sink set with `useAdapterLog(log: AgentLog)`. The orchestrator passes a sink over Nest's `Logger`, the agent its own.
- The adapter always runs next to its daemon, except over SSH. So on local and agent hosts it opens only VNC sockets inside its `consoleSocketDirs`. On an SSH host the path in the live XML is used as is, and the SSH user's permissions are the boundary (ADR-0007).
- Port results hold no `Date`: `HostResources.collectedAtMs` is a number. So results are plain JSON and need no value codec.
- `InMemoryLibvirt` is a fake of several hosts. `hostView(hostId): LibvirtHost` gives one of them in the shape of "Adapter surface", and `inMemoryHostsPort(fake)` in `O/libvirt/testing/in-memory-hosts.ts` serves them as `LibvirtHostsPort`.
- `FakeDaemon` answers libvirt's RPC protocol for tests: over a transport, or on a Unix socket with `listen(socketPath)`, which is what the built agent connects to in `O/libvirt/agent-process.spec.ts`.

The catalog entry `ssh2`, the override `docker-modem>ssh2` and `allowBuilds.ssh2` serve dockerode as well.

### Import rules (`.dependency-cruiser.cjs`)

| Rule | Allows |
| --- | --- |
| `libvirt-rpc-only-through-libvirt-adapter` | only `packages/libvirt-adapter` |
| `rfb-only-through-orchestrator-virtual-machines` | `VM/`, `packages/libvirt-adapter/src/(console\|testing\|integration)` and the web console player's test support |
| `libvirt-adapter-root-only-through-its-hosts` | the package root only from `O/libvirt` and `AG/` |
| `libvirt-over-ssh-only-through-orchestrator-libvirt` | `@rebroid/libvirt-adapter/ssh` only from `O/libvirt`, never from the root, `/contracts` or `AG/` |
| `libvirt-adapter-contracts` | `/contracts` from `O/libvirt`, `VM/`, `O/config` and `AG/` (the agent parses `consoleSocketDirs` with the same functions) |
| `libvirt-adapter-testing-only-from-specs` | `/testing` from `*.spec.ts`, `testing/` and `integration/` |
| `agent-protocol-consumers` | `packages/libvirt-adapter`, `O/host-agents`, `O/libvirt`, `AG/` |
| `agent-protocol-is-standalone` | `agent-protocol` imports no workspace package |
| `orchestrator-libvirt-only-through-public-surface` | `O/libvirt/contracts` and `libvirt.module.ts` from other modules |
| `orchestrator-libvirt-testing-only-from-specs` | specs and `testing/`, because the test worlds of `VM/` call `inMemoryHostsPort` |

`host-agents` is one of `orchestratorDomains` and `vmDomains`. Three rules keep the direction `VM/` → `O/libvirt` → `O/host-agents`.

`scripts/check-package-boundaries.mjs`: `standaloneProtocolPackages` maps a name to a **set** of allowed consumers and also scans `packages/*/src`: `libvirt-rpc` → {`@rebroid/libvirt-adapter`}, `rfb` → {`@rebroid/libvirt-adapter`, `rebroid-orchestrator`}, `libvirt-adapter` → {`rebroid-orchestrator`, `rebroid-host-agent`}, `agent-protocol` → {`@rebroid/libvirt-adapter`, `rebroid-orchestrator`, `rebroid-host-agent`}.

### Adapter surface

```ts
// AD/libvirt-host.ts
export interface LibvirtPorts {
  inventory: LibvirtInventoryPort;
  console: LibvirtConsolePort;
  machineLifecycle: LibvirtMachineLifecyclePort;
  machineDefinition: LibvirtMachineDefinitionPort;
  machineInsights: LibvirtMachineInsightsPort;
  machineProvisioning: LibvirtMachineProvisioningPort;
  machineSnapshots: LibvirtMachineSnapshotsPort;
  machineStorage: LibvirtMachineStoragePort;
  machineTuning: LibvirtMachineTuningPort;
  networkConfig: LibvirtNetworkConfigPort;
  networkLifecycle: LibvirtNetworkLifecyclePort;
  storagePools: LibvirtStoragePoolLifecyclePort;
}

export type LibvirtHostEvent =
  | { type: 'state'; state: HostState }
  | { type: 'change'; change: InventoryChange };

/** One libvirt host. Every factory returns it, so the contract suites run on each kind. */
export interface LibvirtHost {
  readonly hostId: HostId;
  readonly ports: LibvirtPorts;
  state(): HostState;
  subscribe(listener: (event: LibvirtHostEvent) => void): () => void;
  /** May be called again after `stop`. Port calls while stopped reject with `HostUnavailable`. */
  start(): void;
  stop(): Promise<void>;
}

export const createLocalLibvirt: (options: {
  hostId: HostId;
  socketDir: string;
  consoleSocketDirs: readonly string[];
  metrics?: HostMetricsSink;
  /** Tests only. Default: LocalSocketTransport(socketDir). */
  transport?: HostTransport;
}) => LibvirtHost;

export const createRemoteLibvirt: (options: {
  hostId: HostId;
  agents: AgentAccess;                 // from @rebroid/agent-protocol
}) => LibvirtHost;

/** From `@rebroid/libvirt-adapter/ssh`. The orchestrator hands over the stored keys and pins as `SshHostKeys`, so the adapter knows neither the database nor the keyring. */
export const createSshLibvirt: (options: {
  hostId: HostId;
  address: SshHostAddress;             // address, port, username
  keys: SshHostKeys;
  metrics?: SshLibvirtMetrics;
  openers?: SshOpeners;                // tests only
}) => LibvirtHost & { reconnect(): Promise<void>; consoleStatus(): HostConsoleStatus };

/** What the agent serves for this host. */
export const libvirtAgentService: (host: LibvirtHost) => AgentService;

/** Ports whose every call goes to `resolve(hostId)`, read from the first argument. Built from the operation table. */
export const routedLibvirtPorts: (resolve: (hostId: HostId) => LibvirtPorts) => LibvirtPorts;
```

`resolve` throwing becomes a rejected promise. The order of events is a contract of `LibvirtHost`: on connect `state: connected`, then `resynced`; on loss `disconnected`, then the new state; on stop `disconnected`, then `state: disabled`.

The host in `/contracts`:

```ts
export type HostKind = 'local' | 'agent' | 'ssh';
export type HostReasonCode =
  | 'socket-missing' | 'permission-denied' | 'connection-refused' | 'connect-timeout'
  | 'connection-lost' | 'authentication-failed' | 'version-unsupported' | 'protocol-error'
  | 'agent-disconnected' | 'agent-incompatible' | 'agent-link-unavailable'
  | 'host-key-changed' | 'key_unavailable' | 'unknown';
export type HostState =
  | { state: 'disabled' }
  | { state: 'not-enrolled' | 'connecting' | 'unreachable' | 'unsupported' | 'host-key-changed'; since: Date; reason?: SafeReason }
  | { state: 'connected'; since: Date; info: HostInfo };
export interface HostAgentSummary {
  version: string;
  /** Where the connection comes from, as the orchestrator sees it. */
  address: string;
  /** The last other agent refused because this one is connected. */
  duplicate: { at: Date; address: string } | null;
}
/** Never the private key. */
export interface HostSshSummary {
  address: string; port: number; username: string;
  pinnedFingerprint: string | null;
  /** The key the host presented while its state is `host-key-changed`. */
  presentedFingerprint: string | null;
  /** True once the host has connected with its key; the key is then never returned again. */
  keyAuthorized: boolean;
}
export interface HostSummary {
  id: HostId; name: string; kind: HostKind; enabled: boolean;
  /** Null while no agent is linked, and always for a host of another kind. */
  agent: HostAgentSummary | null;
  ssh: HostSshSummary | null;
  state: HostState;
}
export interface OpenedVnc { stream: Duplex; transport: 'local' | 'agent' | 'ssh' }

// libvirt-error.ts: the reason `host_busy` (kind `Timeout`), "The request waited for other work on the host and was not run."
/** Whether a failed change may have run: `ConnectionLost`, `Timeout` without `host_busy`, or no adapter error, such as an abort. */
export const mayHaveRun: (error: unknown) => boolean;
// libvirt-machine-provisioning.ts: 2 min, or 2 h when a disk is copied. The adapter's deadline for `create`
export const createDeadlineMs: (blueprint: MachineBlueprint) => number;
```

The lifecycle service and the activity recorder use `mayHaveRun`. The recorder also excludes `HttpException`: Rebroid's own refusals, such as the machine limit, never reached a host. It writes in one queue per host, and changes made outside Rebroid in another, so one host cannot hold up the records of the others. Of those outside changes it keeps at most 1,000 per host and minute. `pixelEncodingsOf` prefers ZRLE for `'agent'` and `'ssh'`.

## B. Protocol

### Connections

The agent opens TLS to the orchestrator. ALPN says what the connection is for.

| ALPN | Client certificate | Then |
| --- | --- | --- |
| `rebroid-agent-enrol` | none | One JSON line each way, then close |
| `rebroid-agent-calls` | required | HTTP/2, orchestrator is the client. Operations and the inventory feed |
| `rebroid-agent-streams` | required | HTTP/2, orchestrator is the client. Consoles, and later other live screens |
| `rebroid-agent-uploads` | required | HTTP/2, orchestrator is the client. Uploads, so that a large file never delays a console in the same TCP connection |

```ts
// orchestrator
http2.connect('https://agent', { createConnection: () => tlsSocket, settings, maxSessionMemory });
// agent
http2.performServerHandshake(tlsSocket, { settings, maxSessionMemory });
```

Both work with these ALPN values, and the reason of a GOAWAY arrives before the close (checked on loopback with Node 26.15.0).

`agent.hello` is the first call on every HTTP/2 connection:

```ts
export interface AgentHello {
  protocol: number;
  version: string;    // REBROID_VERSION, /^[0-9A-Za-z.+-]{1,64}$/
  instance: string;   // uuid, new per process. A secret between the two ends: it is never logged
}
```

The agent opens `streams` and `uploads` once its `hello` on `calls` was answered. The orchestrator may still be checking for a duplicate then, and answers `no-calls`, so the agent tries again after 1 s. The orchestrator accepts each only with the `instance` of the live `calls` session, replaces an older connection of the same kind and instance, and closes both whenever their `calls` session ends. Below, what is said of `streams` holds for `uploads` too. So a copied certificate cannot take the console traffic of a connected agent. An agent host counts as connected when `calls` is up; `openDuplex` waits up to 5 s for `streams`, and `upload` for `uploads`; otherwise they fail with `HostUnavailable`.

### Settings (`AP/limits.ts`, the same on both ends)

| Constant | Value | Reason |
| --- | --- | --- |
| `STREAM_WINDOW` | 1 MiB (`initialWindowSize`) on `calls` and `uploads` | about 17 MB/s per stream at 60 ms |
| `LIVE_STREAM_WINDOW` | 512 KiB (`initialWindowSize`) on `streams` | about 8 MB/s at 60 ms; a larger one only holds older pictures |
| `CONNECTION_WINDOW` | 64 MiB (`session.setLocalWindowSize`) | `MAX_STREAMS` × `STREAM_WINDOW`, so paused consoles cannot take the window from the others |
| `MAX_STREAMS` | 64 (`maxConcurrentStreams`) | further calls queue in the HTTP/2 client, inside their deadline |
| `MAX_SESSION_MEMORY` | 128 (MB) | Node's default of 10 rejects new streams once windows this large fill |
| `enablePush` | `false` | an agent must not open streams nobody asked for |
| `MAX_MESSAGE_BYTES` | 4 MiB | one input, one result, or all lines of one snapshot: about 1,000 machines |
| `MAX_HELLO_BYTES` | 1 KiB | the reply to `agent.hello` |
| `MAX_JOINING_BYTES` | 64 KiB | what a connection may send before it is let in, besides replies |
| `MAX_JOINS_PER_MINUTE` | 120 | connections for one host from one network. An agent that connects again every second makes fewer |
| `MAX_OVERHEAD_BYTES_PER_MINUTE` | 80 MiB | what belongs to no reply, line or stream, such as GOAWAY, WINDOW_UPDATE and ALTSVC frames. What paused consoles have not read yet counts as well, hence `CONNECTION_WINDOW` + 16 MiB |
| `MAX_JSON_VALUES` | 100,000 | what one message may hold, counted before parsing. 200,000 blocked the event loop for about 550 ms in zod |
| `MIN_LINE_COST_BYTES` | 256 | what a feed line counts for at least, so a flood of tiny lines meets the feed limit too |
| `MAX_ENROLMENT_LINE_BYTES` | 4 KiB | one line, either way |
| `MAX_UNREAD_BYTES` | 32 MiB | unfinished replies of one session together |
| `MAX_LINE_BYTES` | 256 KiB | one feed line: a machine, network or pool |
| `MAX_FEED_BYTES_PER_MINUTE` | 16 MiB | snapshots and changes together, of all connections of a host |
| `MAX_FEED_BACKLOG_BYTES` | 8 MiB | the agent ends a feed whose reader is further behind |
| `MAX_STREAM_INPUT_BYTES` | 8 KiB | travels in a header |
| `PING_EVERY_MS` / `PING_TIMEOUT_MS` | 10,000 / 15,000 | a dead peer is gone within 25 s |

**A hostile agent must not stop the orchestrator**, which also runs devices, automations and the other hosts. So a message is counted before it is parsed: `parseMessage(bytes)` adds up the commas and opening brackets in the raw bytes, refuses more than `MAX_JSON_VALUES`, and then runs plain `JSON.parse` without a reviver. A reply with too many values is `unusable`. A session that exceeds a byte limit is ended with the refusal `misbehaved`, and its host is let in again after 60 s, so an admin can always disable the host. The limits per minute belong to the host, so connecting again does not reset them. A connection that goes over a limit before it was let in uses up the attempts of its network for that minute instead: whoever holds a copied key must not block the host's own agent. A network is an IPv4 address or an IPv6 /64. The agent checks a result against the same limits before it sends it and answers 422 instead, so an honest agent is never cut off for a large pool. The largest allowed hostile message, parsed and validated, blocks the event loop for less than 500 ms (`hostile-agent.spec.ts`).

Two more rules keep a hostile agent cheap. A session parses one message per turn of the event loop, however many arrive together. Result schemas use `listOf(item)` instead of `z.array(item)`: it stops at the first bad item, where zod collects the issues of all of them (up to 1.8 GB for 64 replies). A chunk below 4 KiB on a byte stream is copied, because it would otherwise keep alive the whole 16 KiB record it came in.

Both ends call `setNoDelay(true)` and ping every 10 s. The connection ends when `socket.bytesRead` did not move for 24 s, checked every second, so a slow link that is busy receiving is not cut and a dead one is gone within 25 s.

### Messages

Every exchange is `POST /v1/<name>`. Names are `<service>.<operation>`, for example `libvirt.machineLifecycle.start`.

| Part | Form |
| --- | --- |
| Request header `rebroid-call` | uuid, written to both logs. It is a correlation id only |
| Request body (read, change) | JSON array of the positional arguments, without the `AbortSignal`. Trailing `undefined` arguments are cut |
| Request header `rebroid-input` (duplex, upload) | the same array as base64url JSON; the body carries the bytes |
| Reply 200 | `{"result": …}`; `result` is absent for `undefined` and `null` for `null`. Header `rebroid-now`: the agent's clock in ms |
| Reply 422 | `{"error": WireError}`: the operation ran and failed |
| Reply 400, 404, 503 | bad input, unknown name, agent stopping. No body. The operation did not run |

Absent and `null` object properties stay distinct, which `InterfaceBandwidthChange` and `MemoryLimits` need. Senders therefore never turn `undefined` into `null`.

```ts
export type WireError = { type: string; message: string; [field: string]: string | null };

/** A failure of the link itself. The adapter maps it to its own errors. */
export class AgentLinkError extends Error {
  constructor(readonly kind: 'not-connected' | 'lost' | 'timeout' | 'unsupported' | 'rejected' | 'unusable');
}
/** Reply 422. */
export class OperationFailedError extends Error { constructor(readonly wire: WireError) }
```

The libvirt service encodes `LibvirtAdapterError` as `{type:'libvirt', kind, message, reason}` and `MachineTuningInputError` as `{type:'tuning-input', code, field, message}`. Anything else becomes `{type:'libvirt', kind:'Failed'}` with the fixed message, and only the agent's log has the cause. `createRemoteLibvirt` parses the wire error with zod and builds **real instances** of both classes, because their consumers use `instanceof`. An unknown `kind` becomes `Failed` and an unknown `reason` is dropped. `message` is cut to one line of 300 characters without control characters. It is kept, because it names what was wrong where no code does, such as the volume that already exists.

| `AgentLinkError` | Adapter error for a read | For a change | Meaning for a change |
| --- | --- | --- | --- |
| `not-connected` | `HostUnavailable` | same | was not sent |
| `lost` | `ConnectionLost` | same | may have run |
| `timeout` | `Timeout` | same | may have run |
| `unsupported` (404) | `Unsupported` | same | did not run |
| `rejected` (400, 503) | `Failed` | same | did not run |
| `unusable` (too large, not JSON, wrong shape) | `Failed` | `ConnectionLost` | may have run |

### Validation, hosts and clocks

**Inputs, checked by the agent.** The `args` schemas check type, size and unknown properties: strict objects, finite numbers, arrays up to 1,024 items, strings up to 4 KiB, XML up to 2 MiB. They do not check UUIDs, names or ranges: the adapter does that already and answers with `NotFound`, `Unsupported` or `MachineTuningInputError`, which a 400 would hide. A `hostId` that is not the agent's own is a 400.

**Results, checked by the orchestrator.** Every operation and feed line has a result schema. Unknown properties are dropped, so a newer agent may add fields. A mismatch fails that one call of that one host, so a malformed machine cannot break a list of all hosts.

After validation `createRemoteLibvirt` does two things, and neither reads anything the agent says about itself:

- it sets `hostId`, which only occurs at the top of a result or of an array item, to the id from the certificate;
- it shifts the property the table names as `agentTime` to the orchestrator's clock, by `Date.now() - rebroid-now`. These are `sampledAtMs`, `collectedAtMs` and `readAtMs`, the times of the read itself. Times libvirt or the guest stored (`createdAtMs`, `updatedAtMs`) stay the host's. A `rebroid-now` that is not a whole number between the years 2020 and 2100 makes the reply `unusable`.

An agent is root on its host and can still lie about that host in a valid shape. Code that joins hosts must therefore use the host id, never a UUID alone (see "Callers that change").

### Deadlines, abort, retries

- Every operation has `deadlineMs` in the table. It runs on the orchestrator, includes queue time and is a backstop: the adapter's own shorter deadlines (10 s, 30 s and so on) run in the agent.
- Abort or deadline resets the HTTP/2 stream. The agent aborts a **read** or a stream then. A **change** always runs to its end, because stopping between two libvirt calls leaves half a change.
- An aborted caller gets its own `signal.reason`.
- **Nothing is ever retried automatically**, on either side. So there is no duplicate detection. A lost change is reported as `ConnectionLost`, and the refreshed inventory shows what happened.

### Versions

`PROTOCOL_VERSION = 1`. The orchestrator accepts `SUPPORTED_PROTOCOLS = { min: 1, max: 1 }`.

- Adding an operation, an optional argument or a result field does not change the number. An agent that lacks an operation answers 404, which is the whole capability mechanism.
- Changing or removing one, or adding a value to an enum in a result, raises the number. The orchestrator then keeps the older form until the agents of the two previous minor releases are out of support.
- Outside the range the orchestrator closes with the refusal `incompatible`; the host is `unsupported` with `agent-incompatible`.

**Refusals.** The orchestrator ends an unwanted HTTP/2 session with `goaway(NO_ERROR, 0, Buffer.from(reason))`: `unknown-host` (no record, or another key), `not-accepted` (disabled, or the feature is off), `duplicate`, `incompatible`, `no-calls` (`streams` without its `calls` session), `misbehaved`, and for a new agent that may not take its host over (section C, step 5) `not-ready` and `other-host`. The agent logs the reason and tries again after 30 s (`no-calls`: 1 s, `misbehaved`: 60 s).

A connection that ends **without** a refusal, such as one that broke, tries again within 5 s (section E). So an orchestrator that shuts down closes the link without a reason, and closes it before it stops its hosts: stopping a host ends its `accept`, and the agent would be told `not-accepted` and stay away for 30 s after a restart.

### Inventory feed

`libvirt.inventory.watch` is a request without input whose 200 reply never ends: one JSON object per line. An HTTP/2 stream is ordered and complete, or it ends, so lines need no numbers.

```ts
export type InventoryFrame =
  | { type: 'host'; state: 'connected'; info: HostInfo }
  | { type: 'host'; state: 'connecting' | 'unreachable' | 'unsupported'; reason?: SafeReason }
  | { type: 'resynced' }                                    // a snapshot follows
  | { type: 'machine'; machine: MachineDetail }             // its parts, in any order
  | { type: 'network'; network: NetworkSummary }
  | { type: 'pool'; pool: StoragePoolSummary }
  | { type: 'snapshot'; error: WireError | null }           // its end
  | { type: 'change'; kind: 'machine' | 'network' | 'storage-pool'; uuid: string; change: string };
```

Agent: send the current `host` frame. When libvirt is connected, and again on every `resynced` of the local host, send `resynced`, read the snapshot once, and send its parts and the end. A failed read, or a snapshot over the limits, is the end line with its error. Changes are sent as they come, also between the parts. One feed per connection; a second request replaces the first.

Orchestrator (`createRemoteLibvirt`):

- `host` connected → `state: connected`. Any other `host` frame, or the end of the feed or link, after a `resynced` → `change: disconnected`, then the state.
- `resynced` → `change: resynced`. `readHostSnapshot` called while the listeners of that event run returns a promise for the parts that follow, without a call. It rejects with the error of the end line, with `ConnectionLost` when the feed ends or a new `resynced` arrives, or with `Timeout` when the end takes longer than the 30 s the operation has, so that an agent cannot pile up parts. Every other `readHostSnapshot` uses the operation.
- `change` → passed on.
- A line that is not a JSON object or has too many values reaches `watch` as `undefined`, and counts as a line that fails its schema.
- An unknown `type` is skipped. A line of a known type that fails its schema ends the feed, and the host is `unreachable` with `protocol-error`. A feed that ends while the link is up makes it `unreachable` with `connection-lost`.
- A feed that ended while the link is up is opened again after 1, 2, 4 … 30 s, and after 1 s once it lasted 30 s.

This needs no code for ordering or retries on either end: `VM/inventory/inventory-read-model.service.ts` asks for the snapshot as soon as it hears `resynced`, holds back changes until it has it, and builds again with a backoff when that fails. A change names the object but not its new state, so the read model reads it back, which costs one round trip.

### Streams

- **duplex**: the agent sends 200 only after `openVnc` fully succeeded, so a failure is an ordinary 422. Request body = browser to VM, reply body = VM to browser. A reset in either direction destroys both.
- **upload**: the request body is the file; the agent replies 200 or 422 after libvirt confirmed. `writeVolume` counts bytes: a body that is shorter or longer than `sizeBytes`, or is reset, deletes the partial volume and fails. The agent does this alone, so it also works when the link is gone. The adapter runs 2 uploads per host at once (section E); a third waits, and flow control holds its body back.
- Node reports a cut-off as a clean end: `stream.close(code)` sends END_STREAM first, and the reader gets `end` for a reset and for a lost connection too. So both ends reset with `stream.destroy(error)`, and both wrappers treat an `end` on a destroyed, aborted or reset stream as `AgentLinkError('lost')`.
- A reset right after a reply drops the part of the reply that was not sent yet. So the agent never resets a stream after replying; the caller does, once it has the reply.

### Types of `@rebroid/agent-protocol`

```ts
// what an agent serves
export type ServedOperation =
  | { kind: 'read' | 'change'; input: z.ZodType<unknown[]>; run(args: unknown[], signal: AbortSignal): Promise<unknown> }
  | { kind: 'duplex'; input: z.ZodType<unknown[]>; open(args: unknown[], signal: AbortSignal): Promise<Duplex> }
  | { kind: 'upload'; input: z.ZodType<unknown[]>; receive(args: unknown[], body: Readable, signal: AbortSignal): Promise<unknown> }
  | { kind: 'feed'; feed(send: (frame: object) => void, signal: AbortSignal): void };
export interface AgentService {
  operations: Readonly<Record<string, ServedOperation>>;   // key = full wire name
  encodeError(error: unknown): WireError;
}

// agent side
export interface AgentIdentity { certificate: string; ca: string; privateKey: string; address: string; tokenHash: string }
/** The caller passes the same key again when it retries, because a token belongs to its first key. */
export const enrolAgent: (token: string, signal: AbortSignal, privateKey?: KeyObject) => Promise<AgentIdentity>;
export const createAgentKey: () => KeyObject;
export class EnrolmentError extends Error {
  readonly kind: 'malformed-token' | 'wrong-authority' | 'invalid-token' | 'unavailable';
}
export const backoffMs: (failures: number) => number;
export const hostIdOf: (certificatePem: string) => string;
export const runAgent: (options: {
  identity: AgentIdentity;
  version: string;
  service: AgentService;
  log: AgentLog;
}) => { stop(graceMs: number): Promise<void> };

// orchestrator side
export type AgentStatus =
  | { status: 'not-enrolled' }
  | { status: 'connecting' }        // enrolled; first 35 s after accept()
  | { status: 'disconnected' }
  | { status: 'incompatible' }
  | { status: 'link-unavailable' }
  | { status: 'connected'; session: AgentSession; duplicate: { at: Date; address: string } | null };
export type NewAgentProblem = 'not-ready' | 'other-host';
export interface NewAgentRefusal { reason: NewAgentProblem | 'incompatible'; at: Date; address: string }
/** Asked before a new agent takes its host over. Until then the host stays as it is. */
export type NewAgentCheck = (session: AgentSession) => Promise<NewAgentProblem | null>;
export interface AgentAccess {
  /**
   * Lets this host's agent in until the returned function is called. The listener gets the current status at once,
   * and `connected` again, with the same session, when a duplicate was refused. The first status is `connecting`,
   * or `link-unavailable` after a failed attempt to listen; `not-enrolled` follows once the record was read.
   * Throws when the host is already accepted.
   */
  accept(hostId: string, listener: (status: AgentStatus) => void, checkNewAgent?: NewAgentCheck): () => void;
}
export interface AgentSession {
  readonly version: string;
  readonly address: string;
  /** Resolves with the raw result and the clock offset `Date.now() - rebroid-now`. */
  call(name: string, args: readonly unknown[], options: { deadlineMs: number; signal?: AbortSignal }): Promise<{ result: unknown; offsetMs: number }>;
  openDuplex(name: string, args: readonly unknown[], options: { deadlineMs: number; signal?: AbortSignal }): Promise<Duplex>;
  upload(name: string, args: readonly unknown[], body: Readable, options: { signal?: AbortSignal }): Promise<void>;
  watch(name: string, handlers: { frame(frame: unknown): void; closed(): void }): () => void;
}
export interface AgentLink extends AgentAccess {
  /** Resolves once it listens. Tries again after 1 ... 30 s until then; accepted hosts are `link-unavailable` meanwhile. */
  listen(options: { host: string; port: number }): Promise<{ port: number }>;
  /** Reads the host's record again and closes sessions it no longer allows: after a new token or a removal. */
  refresh(hostId: string): void;
  /** Ends every connection without a refusal, so that agents try again at once. */
  close(): Promise<void>;
}
/** `secretHash` is what the directory stores and `claimToken` gets. */
export const createEnrolmentToken: (input: { address: string; fingerprint: string }) => { token: string; secretHash: string };
export const sha256: (data: string | Buffer) => string;     // base64url
export const listOf: <T>(item: z.ZodType<T>) => z.ZodType<T[]>;   // for result schemas, see "Settings"
/** The stored agent identities. The orchestrator implements it over `host_agents`. */
export interface AgentDirectory {
  /** `enrolmentKeyHash` is null once its time is over. */
  find(hostId: string): Promise<{ keyHash: string | null; enrolmentKeyHash: string | null } | null>;
  /** Atomic. Records `keyHash` as the key that used the token. Null when the token cannot be used by this key. */
  claimToken(secretHash: string, keyHash: string): Promise<{ hostId: string } | null>;
  /** Makes the enrolment key the host's key and clears the token. False when it is no longer the enrolment key. */
  promote(hostId: string, keyHash: string): Promise<boolean>;
}
export interface AgentLinkObserver {
  call(hostId: string, operation: string, outcome: string, seconds: number): void;
  refused(reason: string): void;
  /** An agent with a valid claim did not get its host. The claim stays open. */
  newAgentRefused?(hostId: string, refusal: NewAgentRefusal): void;
}
export type AgentLog = Record<'debug' | 'info' | 'warn' | 'error', (message: string, fields?: Record<string, unknown>) => void>;
export const createAgentLink: (options: {
  authority: Authority; directory: AgentDirectory; log: AgentLog; observer?: AgentLinkObserver; now?: () => number;
}) => AgentLink;
```

### Operation table (`AD/operations/`)

`libvirt-operations.ts` holds one record with a key per port method. It `satisfies` a mapped type over `LibvirtPorts`, so a missing, extra or wrongly typed method does not compile. The generic remote ports, the agent service and `routedLibvirtPorts` are all built from it.

```ts
type OperationSpec<Args extends unknown[], Result> = {
  kind: 'read' | 'change' | 'duplex' | 'upload';
  /** One schema per argument before `signal` and an upload's body; its length says where they go. */
  args: { [Index in keyof Args]: z.ZodType<Args[Index]> };
  result: z.ZodType<Result>;          // not for duplex and upload
  agentTime?: keyof Result;
  deadlineMs: number;                 // not for upload
};
read(args, result, { deadlineMs: 30_000 }); change(args, result, { deadlineMs: 90_000 });
```

The schemas are handwritten in `AD/operations/{args,results}.ts`, each with `schemaOf<T>()`, which compiles only when the schema's output is the contract type `T` exactly. `ref` below means the port's `{hostId, uuid}`.

**Lane** and its subject are what the adapter uses (section E); the subject is the object of `ref` unless the table says otherwise. **Repeat** says what a person may do after an uncertain result. S: repeating gives the same state. G: a repeat is refused or reports an error, and does no harm. U: a repeat acts again. The code uses it nowhere; it is a column here and a comment in the table. **Secret**: input or output may hold one; it is never logged.

| Operation | Kind | Arguments after ref or host | Lane | Repeat | Deadline | Secret |
| --- | --- | --- | --- | --- | --- | --- |
| `inventory.readHostSnapshot` | read | (hostId) | events; pools on pools | S | 30 s | |
| `inventory.readHostResources`, `listNetworks` | read | (hostId) | read | S | 30 s | |
| `inventory.listStoragePools` | read | (hostId) | pools | S | 30 s | |
| `inventory.listVolumes` | read | poolUuid | slow, the pool | S | 30 s | |
| `inventory.getMachine`, `getMachineXml`, `getNetworkXml` | read | | read | S | 30 s | |
| `inventory.getMachineStats` | read | | slow | S | 30 s | |
| `console.getConsoleInfo`, `getRun` | read | | read | S | 30 s | |
| `console.setUpConsole` | change | | change | S | 90 s | |
| `console.openVnc` | duplex | runId | read | S | 15 s to open | bytes |
| `machineLifecycle.start`, `pause`, `resume` | change | | change | G | 90 s | |
| `machineLifecycle.shutdown`, `reboot`, `reset` | change | | change | U | 90 s | |
| `machineLifecycle.forceOff` | change | | power | U | 90 s | |
| `machineLifecycle.setAutostart` | change | enabled | change | S | 90 s | |
| `machineDefinition.hostDevices`, `read` | read | | read | S | 30 s | |
| `machineDefinition.preview` | read | change | read | S | 30 s | input |
| `machineDefinition.apply` | change | change | change | G (revision) | 90 s | input |
| `machineDefinition.discardPending` | change | expectedRevision | change | G | 90 s | |
| `machineInsights.pendingChanges`, `compatibility` | read | | read | S | 30 s | |
| `machineInsights.health`, `guest` | read | | read + slow | S | 30 s | |
| `machineProvisioning.capabilities` | read | (hostId) | read | S | 30 s | |
| `machineProvisioning.domainXml` | read | blueprint | read + slow | S | 30 s | |
| `machineProvisioning.create` | change | blueprint, xml or null | change, or long when a disk is copied; the new machine's uuid | G (uuid) | 125 min | input |
| `machineProvisioning.removalDisks` | read | | read + slow | S | 30 s | |
| `machineProvisioning.remove` | change | {volumes, forceOff} | power, then change, then long | G | 12 min | |
| `machineSnapshots.list` | read | | read | S | 30 s | |
| `machineSnapshots.create` | change | SnapshotRequest | long | G | 11 min | |
| `machineSnapshots.revert` | change | name | long | U | 11 min | |
| `machineSnapshots.delete` | change | name | long | G | 11 min | |
| `machineStorage.listDisks` | read | | read + slow | S | 30 s | |
| `machineStorage.listCheckpoints`, `backup` | read | | read | S | 30 s | |
| `machineStorage.jobStats` | read | options? | slow | S | 30 s | |
| `machineStorage.resizeDisk` | change | target, bytes | change | S | 90 s | |
| `machineStorage.startBlockJob` | change | target, BlockJobRequest | change | U | 90 s | |
| `machineStorage.abortBlockJob` | change | target, pivot | long | G | 150 s | |
| `machineStorage.setBlockJobSpeed` | change | target, MiB/s | change | S | 90 s | |
| `machineStorage.abortJob` | change | | change | G | 90 s | |
| `machineStorage.createCheckpoint` | change | CheckpointRequest | change | G | 90 s | |
| `machineStorage.deleteCheckpoint` | change | name, options? | change | G | 90 s | |
| `machineStorage.beginBackup` | change | BackupRequest | change | U | 90 s | |
| `machineStorage.freezeFilesystems` | change | mountpoints? | change | U | 90 s | |
| `machineStorage.thawFilesystems` | change | mountpoints? | change | S | 90 s | |
| `machineTuning.readTuning` | read | | read + slow | S | 30 s | |
| `machineTuning.set*`, `pin*` (12 methods) | change | as the port | change | S | 90 s | |
| `machineTuning.addIothread`, `removeIothread` | change | id, scope | change | G | 90 s | |
| `networkConfig.read`, `dhcpLeases` | read | | read | S | 30 s | |
| `networkConfig.define` | change | xml | change | S (same xml) | 90 s | |
| `networkConfig.applyLive` | change | updates | change | U | 90 s | |
| `networkLifecycle.start`, `stop`, `remove` | change | | change | G | 90 s | |
| `networkLifecycle.setAutostart` | change | enabled | change | S | 90 s | |
| `networkLifecycle.define` | change | (hostId) definition | change, subject `network-create` | G (name) | 90 s | |
| `storagePools.create` | change | (hostId) spec | change, subject `pool-create` | G (name) | 90 s | |
| `storagePools.activate`, `deactivate`, `remove`, `deleteVolume` | change | | change | G | 90 s | |
| `storagePools.setAutostart` | change | enabled | change | S | 90 s | |
| `storagePools.createVolume` | change | VolumeUploadSpec | long | G (name) | 11 min | |
| `storagePools.uploadVolume` | upload | VolumeUploadSpec | long, then its own connection | G (name) | none | bytes |

Outside the table: `libvirt.inventory.watch` (feed), and `agent.hello` (read) in `agent-protocol` itself.

### Callers in the domain

- `VM/controllers/libvirt-error.interceptor.ts` answers `retryable: true` for `HostUnavailable` and `host_busy`, and for other `ConnectionLost` and `Timeout` only when the HTTP method is GET. `host_busy` is a response code.
- `VM/lifecycle/host-change-runner.ts` has `runAtOnce(work)`: admitted as `vm_change`, but not behind any object's queue. `VirtualMachineLifecycleService.perform` uses it for `force-off` only. Every other change of a machine waits in one queue per machine, so a force-off would otherwise wait up to 10 min for the hung change it is meant to end.
- `VM/inventory/inventory-read-model.service.ts`, `readFresh`: two changes of one machine can overlap, so a read that a later one overtook returns the later one's machine. Otherwise the slow last read of a start would claim an open-machine slot for a machine that a force-off has turned off.
- `VM/provisioning/machine-provisioning.service.ts`, `remove` with `forceOff`: check the volumes and read the machine. When a change that hangs keeps both from being read (`host_busy`), the last snapshot says whether the machine is persistent, and the volumes are checked in the queued step. A persistent one is turned off first with `perform(…, 'force-off')`, ignoring `InvalidState` for a machine that is off; only then the removal is queued, which checks again. A transient machine is gone once it is off, and its disks with it, so it is turned off by its own deletion.
- The same file, `create`: a create may have run although it failed, so the owner record is written **before** `provisioning.create`. After an error without `mayHaveRun`, delete the record and release the address. Otherwise keep both and settle it once `createDeadlineMs(blueprint)` + 1 min have passed since the start, when no create can still be running: as soon as the host's snapshot is live, a missing machine means the record is deleted and the address released with `runAtOnce`. If the record cannot be stored, nothing is created and the address is released. A failed create thus stops counting against the owner's template limit after minutes. The pending cases are kept in memory; after a restart the orphan cleanup (`VM_ORPHAN_GRACE_DAYS`) is the backstop.
- The same file, `assertCloneSource`, filters `snapshotAll().machines` by `hostId` before it maps them by UUID, or a machine with the same UUID on another host could hide that the source is running.

## C. Identity

### Certificates

`AP/x509.ts` is a write-only DER encoder of about 150 lines (sequence, integer, oid, bit and octet string, UTF-8 string, time, context tags) plus `crypto.sign('sha256', tbs, key)`. The alternative, `@peculiar/x509`, would add about ten packages to the process that holds the engine socket. The encoder never **parses** anything: the agent sends its public key as SPKI, not a PKCS#10 request, and Node's `X509Certificate` and `createPublicKey` do all reading.

```ts
export interface Authority { certificate: string /* PEM */; privateKey: KeyObject; fingerprint: string /* base64url SHA-256 of the DER */ }
export const createAuthority: (now: Date) => { certificate: string; privateKeyPem: string };
export const loadAuthority: (certificate: string, privateKeyPem: string) => Authority;
export const issueServerCertificate: (authority: Authority) => { certificate: string; privateKey: string };
export const issueAgentCertificate: (authority: Authority, input: { hostId: string; publicKey: KeyObject }) => string;
```

| | Authority | Orchestrator | Agent |
| --- | --- | --- | --- |
| Key | EC P-256 | EC P-256, in memory only, new at each start | EC P-256, made by the agent, never leaves it |
| Signature | ecdsa-with-SHA256 | same | same |
| Subject | `CN=Rebroid agents <first 8 hex of the key hash>` | `CN=Rebroid orchestrator` | `CN=<hostId>` |
| SAN | none | `DNS:orchestrator.rebroid.internal` | `URI:rebroid:host:<hostId>` |
| Usage | critical CA:TRUE pathlen 0, keyCertSign | digitalSignature, serverAuth | digitalSignature, clientAuth |
| Validity | 20 years from creation − 24 h | the authority's | the authority's |

The serial is 16 random bytes with a clear top bit. Only an `EC` `prime256v1` agent key is accepted.

**There is no renewal.** The host's record names the one key it accepts, and that decides on every connection. Renewing a certificate for the same key would add a call, a timer and a way to strand a host whose clock is wrong, and would protect nothing: whoever holds a stolen key would renew it too.

### Storage

`agent_authority` holds at most one row: the certificate, and the private key sealed with `sealSecret(['agent-authority', 'private-key'], pem)`. `host_agents` holds one row per host that was given a token, with **hashes only** (section D).

- **The authority lives as long as `host_agents` has a row.** `issueToken` makes it, in the transaction that stores the token. When the last row goes with its host, the authority goes too and the listener closes. The next token makes a new one.
- **A new authority without removing hosts.** When `issueToken` finds an authority the current keyring cannot open, it tries once more, because the keyring may have been repaired since the start. If that fails too, it deletes every `host_agents` row and the authority in one transaction and starts over: no agent can connect in that state anyway. Every agent host is then `not-enrolled` until it runs a new command. Host ids stay, so owners, tags and notes survive.
- So a **lost keyring** or a **leaked authority key** (a leaked backup without a passphrase) has one remedy: set a new keyring without the old key, restart, and run a new command on every agent host, and make a new key for every SSH host. `operations.md` says so, and that an old agent trusts the old authority until then.
- Without a keyring, creating a host answers 503, and nothing is replaced. With an authority that cannot be opened, the link stays off, agent hosts are `unreachable` with `agent-link-unavailable`, and the orchestrator keeps running.
- The keyring guard in `workflow-keyring.ts` counts the authority and the sealed keys of SSH hosts, so a missing keyring is never made anew while either exists.

**Backup and restore.** Both tables are in the SQLite part, the keyring in `secrets.sealed`. A restore brings `keyHash` back as it was: agents enrolled before the backup reconnect as soon as their address leads to the restored instance, and a key replaced or a host removed since the backup is accepted again. So the restore summary lists the agent hosts, as it lists external devices and egress routes, with a text that says so (sections D and F). `clearHostLocalState` clears the three enrolment columns, so no open token survives.

### Enrolment

Token: `rbh1_` + base64url of `{"a":"<host:port>","f":"<authority fingerprint>","s":"<32 random bytes, base64url>"}`. It lives 1 hour. The database stores the SHA-256 of the secret, never the token. A new token overwrites all three enrolment columns, so an older token or claim ends at once.

1. The agent makes a key, connects with ALPN `rebroid-agent-enrol` and `rejectUnauthorized: false`, takes the self-signed certificate at the end of the chain from `getPeerCertificate(true)`, compares its SHA-256 with `f`, and closes. Nothing was sent. The server sends leaf and authority.
2. It connects again with `ca` set to that certificate and `servername: 'orchestrator.rebroid.internal'`, so Node does the full verification. That name is checked whatever address is dialled.
3. It sends `{"secret","publicKey"}` (SPKI, base64) in one line of at most 4 KiB.
4. `directory.claimToken(secretHash, keyHash)` accepts an unexpired token that was unused, or used with the **same key** (the reply was lost). The reply is `{"certificate"}` or `{"error":"invalid-token"|"unavailable"}`. An unknown, expired and used token look the same from outside; the orchestrator's log says which.
5. The agent saves its identity and connects. A `calls` connection of that key first has to answer `hello` with a protocol this version speaks, and to pass the host's `checkNewAgent`, if it has one (section D, "From SSH to an agent"). Only then `directory.promote` makes it the host's key and clears the token, and the sessions of the old key are closed. What the host had before is lost at that moment, so an agent that cannot serve the host must not get there. One that fails is refused with `incompatible`, `not-ready` or `other-host`, the host page says so, and the claim stays open for the next attempt. This connection skips the duplicate check, or the running old agent would keep the new one out.

A claimed key is accepted until 10 minutes after the token expires. A claim that is not used by then is void, so nobody can claim a token now and take the host over months later.

Connecting proves possession of the key, so the request needs no signature. Because the switch happens in step 5, an enrolled agent keeps working while a new token is open.

### Accepting a connection

The TLS server uses `minVersion: 'TLSv1.3'`, `requestCert: true`, `rejectUnauthorized: false`, `SSL_OP_NO_TICKET` and a 10 s handshake timeout. It does **not** use `socket.authorized`. `checkAgentCertificate(peer, authority)` requires:

1. `peer.verify(authority public key)` and `peer.checkIssued(authority certificate)`;
2. a SAN that is exactly one `URI:rebroid:host:<id>`. The host id comes from here and nowhere else.

A connection without an ALPN value, or with `calls` or `streams` and a certificate that fails either check, is destroyed before an HTTP/2 session exists for it. Then, with a refusal the agent can read:

3. a record for the id whose `keyHash`, or `enrolmentKeyHash`, is the SHA-256 of the peer's SPKI, else `unknown-host`;
4. an `accept` for the id, else `not-accepted`.

Certificate dates are not checked: the record decides, and a wrong clock must not lock a host out.

**Anonymous connections.** A TCP connection counts as anonymous from its start until it passed all four checks. There are at most 256; one more closes the oldest of the network that has the most, so one network cannot keep an agent out. Many networks together can, which only a firewall prevents: `deployment.md` says to let only the hosts reach the port. An agent that is connected stays connected. The enrolment line must arrive within 5 s, and the connection closes after the reply. Accepted connections need no overall limit, because each host has at most one of each kind, and at most 6 more that have not said `hello` or wait for the duplicate check. The listener takes the raw socket from the server's `connection` event and matches it to its TLS socket by remote address and port.

**Revocation** is the row: removing the host (cascade) or enrolling again changes the only accepted key. `AgentLink.refresh(hostId)` closes sessions that no longer match.

**Two agents with one identity** (a cloned VM or a copied volume). A newcomer on `calls` with the `instance` of the live session is the same process and replaces it. Any other newcomer triggers a ping of the live session with 5 s. If it answers, the newcomer is refused with `duplicate`, a warning is logged, the refusal is counted, and the host page shows its time and address. If not, the newcomer replaces the session. A new token ends the clone.

**Clocks.** Only the agent checks dates, those of the server certificate. An agent whose clock is before the authority's `validFrom` fails with a TLS date error; its log says the host's clock looks wrong.

### What an attacker gets

| Has | Can | Cannot | Remedy |
| --- | --- | --- | --- |
| An unused token | Within its hour, become the agent of that one host: receives its operations, including XML with console passwords, until a new token is used | Reach other hosts. The real agent is refused then; the dialog and the host page show the host name and address of the agent that connected | New token |
| A used or expired token | Nothing | | |
| An agent's certificate and key | Act as that host when the real agent is away, and then keep it out | Get in, or open `streams`, while the real agent is connected; act as another host or as the orchestrator (EKU and SAN differ); run anything on the orchestrator | New token |
| Root on an agent's host | Lie about that host; make the orchestrator read up to the limits of section B, once a minute | Name another host; stop the orchestrator | Disable or remove the host |
| The database | Read hashes, the public certificate, host names | Sign, enrol or connect: the key is sealed | |
| Database and keyring, and control of the address | Act as the orchestrator, which is root on every agent host | | New keyring, new command for every host |
| The listener's port | Handshakes, which take CPU time (about 1,500 a second took 0.7 of a core), and one 4 KiB line; from many networks at once, keep agents from connecting | Guess a 256-bit secret; cut off an agent that is connected | Let only the hosts reach the port |

Replay has no room: TLS 1.3 without tickets or early data, and a token bound to its first key.

## D. Orchestrator

### `O/host-agents`

```ts
export const HOST_AGENTS = Symbol('HOST_AGENTS');
export interface HostAgentsPort extends AgentAccess {
  /** The agent of an accepted host while it is linked: `HostDto.agent` and what the metrics need. */
  connectedAgent(hostId: string): { version: string; address: string; duplicate: { at: Date; address: string } | null } | null;
  /** Null while no command waits for its agent. `refusal` is the last agent that used it and did not get the host. */
  openEnrolment(hostId: string): { refusal: NewAgentRefusal | null } | null;
  /** Stores a new token and overwrites an open one. Makes the authority when there is none, or none that can be opened. */
  issueToken(hostId: string, address: string): Promise<{ token: string; expiresAt: Date }>;
  /** Call after a host was removed: closes its sessions, and drops the authority and the listener when no agent host is left. */
  hostRemoved(hostId: string): Promise<void>;
  /** Ends every connection as a shutdown does. Agents then try again at once. */
  close(): Promise<void>;
}
```

`accept` differs from the link's in one way: accepting an accepted host hands it over. The new listener hears its status at once, a linked agent stays, and the function the older call returned does nothing any more. The switch from SSH needs it.

| File | Role |
| --- | --- |
| `host-agents.module.ts` | Exports `HOST_AGENTS` |
| `host-agents.service.ts` | Implements the port over `createAgentLink` |
| `agent-authority.service.ts` | Creates, seals, opens and drops the authority |
| `persistence/{agent-authority,host-agent}.entity.ts`, `host-agents.repository.ts` | `AgentDirectory` over the two tables |
| `host-agent-metrics.ts` | Metrics below |

The service creates the link and starts listening, without waiting for it, at the first `accept` with an authority in place. So an installation without agent hosts opens no port, `app.module.spec.ts` is unaffected and a port in use cannot stop the boot. Until there is a link, the service answers `accept` itself: `not-enrolled` when there is no authority yet, `link-unavailable` when the authority cannot be opened. The first `issueToken` makes the authority and hands the waiting hosts to the link; one that replaces the authority makes a new link. An authority without a `host_agents` row (a crash during a removal) is dropped at the start.

On shutdown Nest destroys `LibvirtHostsService` first, which calls `close()` before it stops its hosts (section B, "Refusals"). `onModuleDestroy` of this service closes the link again, which does nothing then.

### `O/libvirt`

`hosts/libvirt-hosts.service.ts` keeps the records and one `LibvirtHost` per record, made by the injected `LIBVIRT_HOST_FACTORY`. It implements `LibvirtHostsPort`; the merged events of all hosts are its member `inventoryEvents: LibvirtInventoryEventsPort`, because both ports have a `subscribe`.

- A host runs when `record.enabled`, the feature is on and, for the local host, `app.libvirt.localHostEnabled`. Otherwise it is stopped and `disabled`.
- The `SerialQueue` around `refresh()` stays, and a removed host is forgotten before it is stopped.
- `list()` puts the local host first, then sorts by name.
- `libvirt.module.ts` provides the 12 port tokens as members of `routedLibvirtPorts((hostId) => hosts.portsOf(hostId))`. An unknown host rejects with `NotFound`.
- `LIBVIRT_NETWORK_CONFIG_XML` is `new NetworkConfigXmlCodec()`.

`AgentStatus` → `HostState`: `not-enrolled` → `not-enrolled`; `connecting`, and `connected` until the first `host` frame → `connecting`; `disconnected` → `unreachable` + `agent-disconnected`; `link-unavailable` → `unreachable` + `agent-link-unavailable`; `incompatible` → `unsupported` + `agent-incompatible`; then what the `host` frames say. `since` is the orchestrator's time of the change.

```ts
// O/libvirt/contracts/libvirt-hosts.port.ts
export interface HostEnrolment { command: string; expiresAt: Date }
/** Everything but the name and `enabled` belongs to an SSH host. */
export type HostUpdate = Partial<SshHostInput> & { enabled?: boolean };
export interface LibvirtHostsPort {
  list(): HostSummary[];
  subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;
  consoleStatus(hostId: HostId): HostConsoleStatus;      // for health; `n/a` for a host without an SSH console session
  createAgentHost(input: { name: string; address: string }): Promise<{ host: HostSummary; enrolment: HostEnrolment }>;
  createSshHost(input: SshHostInput): Promise<{ host: HostSummary; publicKey: SshHostPublicKey }>;
  enrol(hostId: HostId, address: string): Promise<HostEnrolment>;
  update(hostId: HostId, input: HostUpdate): Promise<HostSummary>;
  remove(hostId: HostId): Promise<void>;
  // SSH hosts only
  acceptHostKey(hostId: HostId, fingerprint: string): Promise<void>;
  reconnect(hostId: HostId): Promise<HostSummary>;
  getPublicKey(hostId: HostId, from?: string[]): Promise<SshHostPublicKey>;
  rekey(hostId: HostId, from?: string[]): Promise<SshHostPublicKey>;
}
```

`enrol`, `update` and `remove` on the local host fail with `Unsupported`: `syncLocalHost` sets its record from the deployment setting on every refresh, so a change would be undone silently. An operation of SSH hosts fails with `Unsupported` on another kind, and an unknown id with `NotFound`. If the token cannot be stored, `createAgentHost` deletes the new host again.

### SSH hosts

An SSH host keeps what it had before the agent existed and gets fixes. New host features may need an agent; such a feature answers `Unsupported` for an SSH host.

- **Key.** `createSshHost` makes an ed25519 key pair and seals the private half (`sealSecret`, context `['libvirt-host', <hostId>, 'ssh-private-key']`). The admin puts the public half on the host. `getPublicKey` returns it until the host has connected with it once, then never again.
- **Pin.** The first connection pins the host's key, unless the admin gave a fingerprint. Another key later makes the state `host-key-changed` until an admin accepts the key that was presented.
- **New key.** `rekey` stores a pending pair, which replaces the current one after the first connection with it.
- **Connections.** At most 12: 9 for the lanes, 2 for uploads and one for all consoles (section E). Each lane and upload connection has one session channel, and the console connection has none (`direct-streamlocal` does not count), so a default sshd's `MaxSessions` 10 is kept. At most 3 connections of a host log in at the same time, so `MaxStartups` 10:30:100 is kept too. The transport remembers the type of a pinned host key, so only the first connection has to try several.
- **Consoles** use `direct-streamlocal` channels. A channel the host's sshd refuses is `Denied` with the reason `console_forwarding_refused`, and `consoleStatus` tells health.

### From SSH to an agent

`enrol` works for an SSH host too. The host stays on SSH until an agent with the new key has proved that it can replace it. The check reads the host information from the agent's inventory feed: without it after 15 s the agent is refused with `not-ready`, and with another host name than SSH reported last with `other-host`. The host name is the only thing both ways report of the machine itself; a host SSH has not reached since the start is not compared. Then the promotion makes it an `agent` host and clears its SSH columns, in one transaction. The host accepts its agent beside the running SSH connection, which ends when the agent takes over; a token nobody uses changes nothing. A disabled host lets no agent in. If the link breaks between the promotion and the switch, the host is an `agent` host already and its agent's next connection serves it. Its id stays, and with it owners, tags and notes.

Nothing converts a host by itself, and an `agent` host does not become an SSH host.

### Migration `1800000021000-add-host-agents.ts`

`up` rebuilds `libvirt_hosts` without `poolSize` and with `kind CHECK (kind IN ('local','agent','ssh'))`. Every row and every other column stays as it is, so SSH hosts keep working. Then:

```sql
CREATE TABLE agent_authority (
  id INTEGER PRIMARY KEY CHECK (id = 1), certificate TEXT NOT NULL, sealedPrivateKey TEXT NOT NULL,
  createdAt datetime NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE host_agents (
  hostId TEXT PRIMARY KEY REFERENCES libvirt_hosts(id) ON DELETE CASCADE,
  keyHash TEXT, enrolmentTokenHash TEXT UNIQUE, enrolmentExpiresAt datetime, enrolmentKeyHash TEXT
);
```

`down` drops both tables, deletes `agent` rows (they have no address) and restores the exact table of migrations 11000, 12000 and 19000. `find` returns `enrolmentKeyHash` until 10 minutes after `enrolmentExpiresAt`.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST_AGENT_BIND_HOST` | `0.0.0.0` | Listener address. Separate from `ORCHESTRATOR_BIND_HOST`, which the supervisor sets to loopback |
| `HOST_AGENT_PORT` | `3444` | Listener port |
| `REBROID_AGENT_PORT` | `HOST_AGENT_PORT` | The published port, added to an address without one |

Section `app.hostAgents = { bindHost, port, publicPort, image }`. `image` is `ghcr.io/maeek/rebroid/host-agent:<tag>` by the same tag rule as the egress adapter's image. The `LIBVIRT_*` variables are for the local host.

### REST (`VM/controllers/hosts.controller.ts`, base `/virtual-machines/hosts`)

| Route | Request | Reply |
| --- | --- | --- |
| `GET /` | | `HostDto[]` |
| `POST /` | `{ kind: 'agent', name, address }` or `{ kind: 'ssh', name, address, port?, username, hostKeyFingerprint? }` | 201 `{ host: HostDto, enrolment: HostEnrolmentDto \| null, publicKey: HostPublicKeyDto \| null }`, exactly one of the two set |
| `PATCH /:hostId` | `{ name?, enabled? }`, for an SSH host also `{ address?, port?, username?, hostKeyFingerprint? }`; at least one | 200 `HostDto`; 422 for the local host, and for the SSH fields of another kind |
| `DELETE /:hostId` | | 204 |
| `POST /:hostId/enrolment` | `{ address }` | 200 `HostEnrolmentDto` |
| `GET /:hostId/resources` | | `collectedAt` is an ISO string |
| `GET /:hostId/public-key` | `from` | 200 `HostPublicKeyDto`; SSH only |
| `POST /:hostId/rekey` | `{ from? }` | 200 `HostPublicKeyDto`; SSH only |
| `POST /:hostId/reconnect` | | 200 `HostDto`; SSH only |
| `POST /:hostId/accept-host-key` | `{ fingerprint }` | 204; SSH only |

The routes marked "SSH only" answer 422 for other kinds.

```ts
HostDto { id: string; name: string; kind: 'local' | 'agent' | 'ssh'; enabled: boolean; agent: HostAgentDto | null; openEnrolment: HostOpenEnrolmentDto | null; ssh: HostSshDto | null; state: HostStateDto }
HostAgentDto { version: string; address: string; duplicate: { at: string /* ISO */; address: string } | null }
HostOpenEnrolmentDto { refusal: { reason: 'incompatible' | 'not-ready' | 'other-host'; at: string /* ISO */; address: string } | null }   // set until an agent took the host over
HostSshDto { address: string; port: number; username: string; pinnedFingerprint: string | null; presentedFingerprint: string | null; keyAuthorized: boolean }
HostStateDto.state: 'disabled' | 'not-enrolled' | 'connecting' | 'connected' | 'unreachable' | 'unsupported' | 'host-key-changed'
HostEnrolmentDto { command: string; expiresAt: string /* ISO */ }
```

The `address` of an agent host, which is where the agent reaches Rebroid: a host name, IPv4 or bracketed IPv6 address with an optional port, 1–255 characters, parsed with `new URL('tcp://' + address)` and without user, path or query. The web checks the same rules as the DTOs, for SSH fields too, so a mistake shows at its field.

`RestorePreflightWarningsDto` has `agentHosts?: RestoreNamedDeviceDto[]`, read from the `agent` rows of the staged database by `orchestrator-staged-preparer.ts` beside `egressRoutes`.

`command` is the text of section G with the token filled in. The orchestrator builds it because it knows its image tag.

### Metrics, health, audit

- `rebroid_libvirt_host_state{host,state}` for every host; `libvirt-hosts.service.ts` reports it for agent hosts, the adapter for the others. `rebroid_libvirt_call_duration_seconds`, `_call_errors_total`, and `_pool_in_flight` and `_pool_queued` with a `lane` label, are for local and SSH hosts. The consoles of SSH hosts have two metrics of their own, for sessions and channels.
- For agents: `rebroid_agent_call_duration_seconds{host,operation,outcome}` and `rebroid_agent_refused_total{reason}`. `operation` comes from the table, so its values are bounded.
- In health and setup, `not-enrolled` counts as configured but not ready. Health shows the console channel status of SSH hosts.
- The security audit has three checks about SSH hosts: key pinning, key storage and access. They read `VirtualMachinesAuditInput.sshHosts`.
- Audit records are written by the web actions (section F). The orchestrator logs enrolment, connection and refusal with host id, address and reason.

## E. Agent and connection lanes

### Process (`AG/`)

`index.ts` (start and signals), `config.ts` (zod over the environment), `identity-file.ts` (reads and writes the identity), `identity.ts` (steps 1 to 3 below), `log.ts` (an `AgentLog` over `formatLogLine` as in the firewall agent, also passed to `useAdapterLog`).

| Variable | Default |
| --- | --- |
| `REBROID_AGENT_TOKEN` | none |
| `REBROID_AGENT_STATE_DIR` | `/var/lib/rebroid-agent` |
| `LIBVIRT_SOCKET_DIR` | `/var/run/libvirt` |
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu` |
| `REBROID_LOG_LEVEL` | `info` |

There is no configuration file and no local policy file: one container and five variables cover part one.

1. Read `<state dir>/identity.json` (`AgentIdentity`, mode 0600, directory 0700, written to a temporary file, fsynced, renamed).
2. If a token is set and its hash is not the identity's `tokenHash`, enrol with the key in `enrolment.json`, which is written before the first attempt and removed with the new identity. The orchestrator binds the token to that key, so a process that starts after a lost reply gets the same certificate. On success replace the identity. Otherwise try again after 1 … 30 s, and after `invalid-token` every 60 s with the same message. An agent that has an identity uses it again when the token is refused, or after 2 minutes of other failures. A restart with a spent token is therefore harmless.
3. With neither, log that a token is needed and exit with code 78.
4. `createLocalLibvirt({ hostId, … }).start()`, then `runAgent({ service: libvirtAgentService(host), … })`. libvirt and the link are independent: losing one does not restart the other.

**Reconnect** after 1, 2, 4, then at most 5 s, with full jitter; back to 1 s once a session lasted 60 s. The cap is low because an orchestrator restart makes several attempts fail in a row, and its hosts should be back seconds after it. A refusal has its own wait (section B). The same problem in a row is a warning once, then a debug line.

**Stop** (SIGTERM, SIGINT): refuse new operations with 503, close the feed and the consoles, wait up to 25 s for running changes, close libvirt, exit 0. A second signal exits at once. `docker run` gets `--stop-timeout 30`.

**Logs** name the operation, call id, outcome and duration. They never hold arguments, results, XML, tokens, keys or `instance`; libvirt's raw error text goes to this local log only.

### Lanes (`AD/connection/host-lanes.ts`)

These are the lanes of one host, of any kind. An agent has them in its process, a local or SSH host in the orchestrator. libvirtd runs 5 calls per client and then stops reading that connection, keepalive included. It cannot cancel a call. It has 20 workers by default for all clients. So calls that can wait get connections of their own.

| Lane | Connections × calls | For |
| --- | --- | --- |
| `events` | 1 × 32 | Event subscriptions, keepalive, the machines and networks of a snapshot |
| `read` | 2 × 32 | Calls libvirtd answers from its own state |
| `slow` | 1 × 3 | Reads that wait for QEMU, a guest agent or storage |
| `pools` | 1 × 1 | Listing the storage pools, so that hung machines cannot stop a host snapshot |
| `change` | 2 × 3 | Everything that changes something and is not named below |
| `long` | 1 × 3 | Snapshot create, revert and delete, `abortBlockJob`, creates that copy a disk, and creating, refreshing and deleting volumes for `createVolume`, `uploadVolume` and `remove` |
| `power` | 1 × 2 | Turning a machine off by force |
| uploads | 2 × 1 | The `storageVolUpload` stream, each on its own connection without keepalive (`openDedicatedClient`, which lets a third caller wait) |

That is at most 3 + 1 + 6 + 3 + 2 + 2 = **17 waiting calls**, which leaves 3 workers for fast reads and other clients such as `virsh`. An upload makes and refreshes its volume on `long`, so its own connection only carries the stream. Lanes open on first use, except `events` and `read`, and close with the host.

**One waiting call per subject and lane.** Every lane but `events` and `read` runs at most one call per subject: the machine, network or pool uuid, or a fixed key for an object without one (operation table). A hung machine therefore holds at most one slot in each lane.

**A read is `read` only if it takes no job of the machine and touches no storage.** The rest goes to `slow`: `domainGetBlockInfo`, `domainGetBlockJobInfo`, `domainGetBlockIoTune`, `domainGetDiskErrors`, `domainMemoryStats`, `domainGetIothreadInfo`, `domainGetJobStats`, `connectGetAllDomainStats`, `domainGetGuestInfo`, `domainInterfaceAddresses` with the agent source, and every read of a volume or a pool, because a pool stays locked while it is refreshed **[libvirt source]**. `host-lanes.ts` lists every call by this rule. Two of them are special:

- `domainGetXmlDesc` takes a job since libvirt 11.0 and waits up to 30 s for one that hangs **[libvirt source]**. Reads go through `readDomainXml`: it asks `domainGetControlInfo`, which takes no job, until the job is free, and gives up with `host_busy` after 1 s. A list or `getMachine` then shows the machine with the `xml-unreadable` warning; every other read of its XML fails with `host_busy`.
- `connectGetAllDomainStats` with `NOWAIT` skips a machine whose job is taken, but still takes one on a machine that has hung since the last call, and then one call waits for all machines of its batch **[libvirt source]**. So `getMachineStats` asks for one machine per call, on `slow` with the machine as subject, and nothing is batched.

**`remove`** is split, because its force-off must not wait behind the call it is meant to end: look up and check on `read`, destroy on `power` when `forceOff` is set and the machine runs, undefine on `change`, then delete each volume on `long` with its pool as subject, 10 min for all of them.

```ts
export type HostLane = 'events' | 'read' | 'slow' | 'pools' | 'change' | 'long' | 'power';
export interface HostCallOptions {
  /** The libvirt procedure; a constant, since it is a metrics label. */
  procedure: string;
  lane: HostLane;                       // Deadline: 10 s for events, read, slow and pools, 30 s otherwise
  subject?: string;                     // required for every lane but events and read, and to use `slow` below
  signal?: AbortSignal;
  deadlineMs?: number;                  // includes queue time
}
/** Runs one call of a read on the slow lane, for the read's subject and within its deadline. */
export type SlowCall = <R>(call: (client: LibvirtClient, signal: AbortSignal) => Promise<R>) => Promise<R>;
export interface HostCalls {
  call<T>(options: HostCallOptions, fn: (client: LibvirtClient, signal: AbortSignal, slow: SlowCall) => Promise<T>): Promise<T>;
  openDedicatedClient(signal?: AbortSignal): Promise<LibvirtClient>;
}
```

`CallPool` takes `{ connections, perConnection, onePerSubject }` and has a FIFO queue that skips entries whose subject is busy.

**A slot is free when the daemon answered**, not when the caller gave up. In `libvirt-rpc` an aborted call stays in `#pending`, marked abandoned, until its reply or the connection's end, and does not count in `#inUse()`. Its export says when that is:

```ts
/** Resolves once every call started with this signal was answered or its connection closed. */
export const callsAnswered: (signal: AbortSignal) => Promise<void>;
```

The pool gives every task a signal of its own, also a slow call inside a read, and awaits `callsAnswered` of it before it releases the slot.

**The limit of this.** A slot whose call QEMU never answers stays taken until the machine is forced off or the connection closes, because the daemon's worker is taken too. So three hung machines fill `slow` and six fill `change`. Then fast reads, events, lists and force-off still work, and other slow reads and changes of that host end with `Timeout` and the reason `host_busy` instead of adding to the pile. The pool logs the subjects that hold a full lane, once a minute, and `_pool_in_flight{lane}` shows it. Forcing one of the machines off frees its slots, unless the kernel cannot end its QEMU process.

Hung **storage** is worse, and lanes cannot help: libvirt opens a machine's files while it holds that machine's lock, and `connectListAllDomains` takes the lock of every machine **[libvirt source]**. Then even the lists of that host can wait until the storage is back. Other hosts are not affected.

`createVolume` has a deadline of 10 min, `uploadVolume` none.

## F. Web

### Pages and components

| File | Role |
| --- | --- |
| `H/add-host-dialog.tsx`, `add-host-stepper.tsx`, `add-ssh-host-steps.tsx` | One `ResponsiveDialog`. **Details**: the connection (**Agent**, selected, or **SSH**, "Not recommended. Slower, and some features need an agent."), the name and the address. Then **Agent** (command, live state), or **Authorize** and **Connect** for SSH |
| `H/host-enrolment.tsx` | `CopyBlock` with the command, expiry as `DateTimeValue`, and the host's state. Used by both dialogs and the host page |
| `H/switch-to-agent-dialog.tsx` | **Switch to an agent** for an SSH host: the Rebroid address, then the command and the live state. It belongs to the page, not to a section, so it still shows the agent it brought in after the host's kind has changed |
| `H/host-sections.tsx` | Overview has **Agent version** and **Agent address**. Connection has the name and **Enabled**. Section **Agent**: the field **Rebroid address**, which a new command needs, the secondary button **New enrolment command** and a `Notice` while `agent.duplicate` is set. An SSH host has no such section |
| `H/host-ssh-sections.tsx`, `host-access-key.tsx`, `host-connect-status.tsx`, BFF `hosts/[hostId]/public-key` and `host-consoles` | SSH only: address, port and user, the key and how to restrict it, a changed host key, the console channel, **Reconnect** and **Try now** |
| `H/hosts-grid.tsx`, `H/host-model.ts` | The grid shows the kind. It has no console column or filter, because only SSH hosts would have something to show there |
| `H/use-live-hosts.ts` | Polls every 3 s while a host is `connecting` or `not-enrolled` |
| `W/server/orchestrator/virtual-machines/{client,schemas,reads}.ts`, `actions/host-actions.ts` | `createHostAction`, `enrolHostAction(hostId, address)`, `updateHostAction`, `removeHostAction`, and for SSH `acceptHostKeyAction`, `rekeyHostAction`, `reconnectHostAction` |
| `W/hooks/use-virtual-machine-action-runner.ts`, `machine-page-client.tsx`, `raw-machines-grid.tsx`, `virtual-machine-actions.tsx` | **Force off** stays enabled while another action of the machine is pending, and the confirmation of an action closes when it is confirmed, so a hanging one does not cover the page. Everything else is disabled meanwhile |
| BFF `machines/[hostId]/[uuid]/force-off`, `W/lib/http/force-off-virtual-machine.ts` | **Force off** is a POST to this route instead of a Server Action: the browser runs Server Actions one after another, so it would wait behind the one that hangs |
| Backups | The create dialog has one notice for hosts with an agent and one for SSH hosts, each only while such a host exists. The restore dialog lists `warnings.agentHosts` beside the egress routes |

Behaviour:

- The address field starts with the host name of the current page (`window.location.hostname`). It is empty for `localhost` and loopback addresses.
- The command lives in dialog or section state only. It is not cached, not in a URL and is cleared on close.
- The dialog shows which host connected and from where, and the button **Done**, as soon as the polled host is `connected`. If someone else used the token, this is where the admin sees it. Closing earlier is fine: the host page offers a new command.
- When the time is up and no new agent has enrolled, the command gives way to the expired text and **New enrolment command**.
- A command counts as used once the host is a connected `agent` host without an `openEnrolment`. A host that already has an agent stays connected meanwhile, and its agent may reconnect, so neither says anything about the command. Until then the page reads the hosts every 3 s, and it shows why the last agent that used the command was refused.
- For a host that already has an agent, **New enrolment command** asks first with `ConfirmMutationDialog`.
- An SSH host's page shows on both tabs a `Notice` that SSH is not recommended, with the secondary button **Switch to an agent**, below a notice or a connection problem that needs action.
- The dialog that deletes a machine reads its disks first. When that fails with `host_busy` and the machine runs, its error offers **Force off**, after which the disks are read again.
- Machines of a `not-enrolled` host are unknown and use the existing stale and unknown notices.

Audit through `recordAuditEvent`, category `virtual_machine`, resource type `virtual_machine_host`: `virtual_machine_host.create` (with the kind), `.enrol`, `.update` (names of the changed fields), `.accept_host_key` (with the fingerprint), `.rekey`, `.delete`. Never the command. Reconnect is not recorded.

### Texts (`virtualMachines.json`)

| Key | English | Polish |
| --- | --- | --- |
| `hostState.not-enrolled` | Waiting for agent | Oczekuje na agenta |
| `hostReason.agent-disconnected` | The agent on the host is not connected. | Agent na hoście nie jest połączony. |
| `hostReason.agent-incompatible` | The agent's version does not work with this version of Rebroid. | Wersja agenta nie działa z tą wersją Rebroid. |
| `hostReason.agent-link-unavailable` | Rebroid cannot accept agent connections. | Rebroid nie może przyjmować połączeń agentów. |
| `hostNotice.unknown.not-enrolled` | Host {name} is waiting for its agent. Its machines are not known yet. | Host {name} oczekuje na agenta. Jego maszyny nie są jeszcze znane. |
| `hostNotice.stale.not-enrolled` | Host {name} is waiting for its agent. States are from {time}. | Host {name} oczekuje na agenta. Stany z {time}. |
| `hosts.emptyDescription` | Add a host to run virtual machines on it. | Dodaj hosta, aby uruchamiać na nim maszyny wirtualne. |
| `hosts.kind.agent` | Agent | Agent |
| `hosts.overview.agentVersion` | Agent version | Wersja agenta |
| `hosts.overview.agentAddress` | Agent address | Adres agenta |
| `hosts.connection.description` | The host's name and whether Rebroid uses it. | Nazwa hosta i to, czy Rebroid go używa. |
| `hosts.addDialog.agentDescription` | A Rebroid agent runs on the host and manages its libvirt. | Na hoście działa agent Rebroid, który zarządza jego libvirt. |
| `hosts.ssh.description` | Not recommended. Slower, and some features need an agent. | Niezalecane. Działa wolniej, a niektóre funkcje wymagają agenta. |
| `hosts.ssh.switch` | Switch to an agent | Przełącz na agenta |
| `hosts.ssh.dialogDescription` | The host stays on SSH until the agent connects. Its machines keep their owners, tags and notes. | Host pozostaje na SSH, dopóki agent się nie połączy. Jego maszyny zachowują właścicieli, tagi i notatki. |
| `hosts.connection.enabledDescription` | The agent of a disabled host is not let in. | Agent wyłączonego hosta nie jest wpuszczany. |
| `hosts.addDialog.steps.agent` | Agent | Agent |
| `hosts.addDialog.address` | Rebroid address | Adres Rebroid |
| `hosts.addDialog.addressDescription` | The agent connects to this address. Without a port, Rebroid adds the port of its agent listener. | Agent łączy się z tym adresem. Bez portu Rebroid dodaje port, na którym przyjmuje agentów. |
| `hosts.addDialog.agentTitle` | Start the agent on {name} | Uruchom agenta na hoście {name} |
| `hosts.addDialog.submit` | Add host | Dodaj hosta |
| `hosts.agent.title` | Agent | Agent |
| `hosts.agent.description` | The agent connects to Rebroid from the host. | Agent łączy się z Rebroid z hosta. |
| `hosts.agent.command` | Run this on the host | Uruchom to na hoście |
| `hosts.agent.commandDescription` | Starts the agent in Docker. The command works once, until `<time></time>`. | Uruchamia agenta w Dockerze. Polecenie działa raz, do `<time></time>`. |
| `hosts.agent.expired` | The command has expired. | Polecenie wygasło. |
| `hosts.agent.waiting` | Waiting for the agent to connect. This updates by itself. | Oczekiwanie na połączenie agenta. Widok odświeża się sam. |
| `hosts.agent.connected` | {hostname} is connected from {address}. | Host {hostname} jest połączony z adresu {address}. |
| `hosts.agent.duplicate` | Another agent with the identity of this host was refused. Last attempt: `<time></time>`, from {address}. | Odrzucono innego agenta z tożsamością tego hosta. Ostatnia próba: `<time></time>`, z adresu {address}. |
| `hosts.agent.refused.incompatible` | The agent from {address} was refused. Its version does not work with this version of Rebroid. | Odrzucono agenta z adresu {address}. Jego wersja nie działa z tą wersją Rebroid. |
| `hosts.agent.refused.not-ready` | The agent from {address} connected, but it does not reach libvirt. | Agent z adresu {address} połączył się, ale nie ma dostępu do libvirt. |
| `hosts.agent.refused.other-host` | The agent from {address} was refused. It runs on another machine than this SSH host. | Odrzucono agenta z adresu {address}. Działa na innej maszynie niż ten host SSH. |
| `hosts.agent.renew` | New enrolment command | Nowe polecenie rejestracji |
| `hosts.agent.renewTitle` | Create a new command for {name}? | Utworzyć nowe polecenie dla hosta {name}? |
| `hosts.agent.renewDescription` | The current agent works until the new command runs on the host and replaces it. | Obecny agent działa, dopóki nowe polecenie uruchomione na hoście go nie zastąpi. |
| `hosts.agent.renewPending` | Creating | Tworzenie |
| `hosts.agent.renewFailed` | Could not create the command | Nie udało się utworzyć polecenia |
| `hosts.problem.not-enrolled` | {name} is waiting for its agent | {name} oczekuje na agenta |
| `hosts.problem.unsupported` | {name} is not supported | {name} nie jest obsługiwany |
| `hosts.agent.copy` | Copy {what} | Kopiuj: {what} |

`<time></time>` is a rich text tag that the page fills with a `DateTimeValue`.

In other files:

| Key | English | Polish |
| --- | --- | --- |
| `errors`: `host_busy` | The request waited for other work on the host and was not run. | Żądanie czekało na inne zadania hosta i nie zostało wykonane. |
| `settingsBackups`: `hostAgents` | The backup holds the authority that agents trust, and the keyring in it opens that authority. Agents enrolled before the backup reconnect after a restore when their address leads to this instance. | Kopia zawiera urząd certyfikacji, któremu ufają agenci, a pęk kluczy w kopii go otwiera. Agenci zarejestrowani przed utworzeniem kopii łączą się po przywróceniu, gdy ich adres prowadzi do tej instancji. |
| `settingsBackups`: restore warning `agentHost` | Host {name} returns with the agent it had at the time of the backup. An agent enrolled later needs a new command. | Host {name} wraca z agentem z chwili utworzenia kopii. Agent zarejestrowany później wymaga nowego polecenia. |

## G. Deployment

**Image** `ghcr.io/maeek/rebroid/host-agent`, from `apps/host-agent/Dockerfile` with the repository root as context: the same pinned `node:26-alpine` and Corepack, the pattern of the `firewall-agent-build` stage (install filtered, build `core`, `libvirt-rpc`, `rfb`, `agent-protocol`, `libvirt-adapter`, `pnpm deploy --prod`, build the app), and a runner with only `tini`, `node_modules` and `dist`. `ARG REBROID_VERSION` last. No port, no health check: the host's state in Rebroid is the health. `linux/amd64`, as every image.

Its own image, because a libvirt host should not need nginx, web and the firewall tools.

**Command** (`HostEnrolment.command`):

```sh
docker pull ghcr.io/maeek/rebroid/host-agent:v1.2.3 && {
  { docker stop rebroid-host-agent; docker rm rebroid-host-agent; } >/dev/null 2>&1
  docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 30 \
    --read-only --tmpfs /tmp --security-opt no-new-privileges \
    -v rebroid-host-agent:/var/lib/rebroid-agent \
    -v /var/run/libvirt:/var/run/libvirt \
    -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \
    -e REBROID_AGENT_TOKEN=rbh1_... \
    ghcr.io/maeek/rebroid/host-agent:v1.2.3
}
```

The same command works for a new agent, a new token and an update. It pulls first, so a failed pull leaves the running agent alone, and it stops the old agent instead of killing it, so running changes get 25 s to finish. A longer one, such as a volume copy, is cut off; `operations.md` says so. Directories are mounted, not sockets, so a libvirtd restart does not break the agent. It runs as root, because `libvirt-sock` and QEMU's sockets are root's on most distributions. No host network, no `/dev/kvm`, no engine socket. **Untested:** `--read-only`, dropped capabilities, and SELinux hosts, where `docs/deployment.md` names `--security-opt label=disable`. Do not add `--cap-drop` before it was tried on a real host.

**Update:** the same command without the token line, documented in `operations.md`. Update the orchestrator first.

**Compose**

- `compose.yaml`: `rebroid` publishes `"${REBROID_AGENT_PORT:-3444}:3444"`. Service `host-agent` with `profiles: [host-agent]`, image, build, platform and the three volumes. As with `egress-adapter`, it exists so the bake file finds a build and an operator can pull the image.
- `compose.proxy.yaml` has `"${REBROID_AGENT_BIND_ADDRESS:-0.0.0.0}:${REBROID_AGENT_PORT:-3444}:3444"` in its `!override` list. Agents speak TLS with client certificates, so a proxy must pass this port through without ending TLS.
- `compose.test.yaml` publishes `"${TEST_AGENT_PORT:-3445}:3444"` and sets `REBROID_AGENT_PORT` to the same port, so the enrolment command names it.
- `deploy/app/Dockerfile` builds the two packages after `rfb`, `agent-protocol` before `libvirt-adapter`. `EXPOSE 3102 3443 3444`.
- `docker-bake.hcl` has `host-agent` in its matrix.
- `check-compose-wiring.mjs` checks the two published ports of `rebroid`, the host agent's service, profile, image and mounts, `REBROID_AGENT_PORT`. Production still mounts no libvirt directory into `rebroid`.

**CI and release**

- `checks.yml` builds the image with the others. The libvirt and console jobs run in `@rebroid/libvirt-adapter`; the daemon image of the console suite has an sshd for the SSH hosts.
- A person makes the package public after its first publish to GHCR.

**Docs.** For operators: `deployment.md` (hosts, port 3444, proxy, SELinux, offline hosts), `configuration.md`, `operations.md` (update and replace an agent, an unreachable host, moving Rebroid, after a restore, a lost keyring or a leaked backup), `user-guide.md`, `compatibility.md`, `SECURITY.md`. For developers: `CONTRIBUTING.md`, `AGENTS.md`, `GLOSSARY.md`, ADRs 0003, 0005, 0006, 0007 and 0010.

## H. Tests

What the suites prove, by part.

### Adapter

- A fake daemon that never answers one machine: reads, changes and `forceOff` of nine others finish within their deadlines; the hung machine holds one slot per lane, also after its callers timed out; with uploads running there are at most 17 waiting calls and never 5 on one connection.
- On that machine, `forceOff` and `remove` with `forceOff` succeed while a change hangs.
- As many hung machines as `slow` and `change` have slots: lists, details, events and force-off still work, others fail with `host_busy`, and a force-off frees the slots.
- A late reply frees the slot; a closed connection frees all.
- `libvirt-operations.spec.ts`: every table entry accepts a valid sample of its arguments and result and returns the result unchanged; it refuses a wrong type, an extra argument property and an oversized string. A malformed UUID and an out-of-range number pass the schema and fail in the adapter as they do locally. Every `*AtMs` field of a result is either an `agentTime` or on the list of stored times.
- `routedLibvirtPorts` covers every method.
- The feed: a change between the parts of a snapshot reaches the listener; an end line with an error, a second `resynced` and a lost link each reject the pending snapshot.
- Upload with too few bytes, too many bytes and a reset leaves no volume.
- The contract suites run on `InMemoryLibvirt`, the console one for a local and an SSH host, and in containers on a real daemon. The console suite also runs over the daemon's own sshd.
- The three SSH parts: the transport against an in-process `ssh2` server, at most 3 logins at once, and `ssh2` absent from what the root, `/contracts` and the agent load.

### Protocol and agent

With `node --test` and real TLS sockets on loopback:

- `x509.spec`: Node's `X509Certificate` reads every profile, `verify` and `checkIssued` hold, and a real TLS 1.3 handshake succeeds in both directions. Dates before and after 2050.
- Refused: no certificate, no ALPN value, another authority, a forged signature, a wrong key for the id, two SANs, an unknown or not accepted host, an agent certificate used as the server, a pushed stream.
- 40 idle anonymous connections do not keep an agent out; an enrolment without a line ends after 5 s.
- Enrolment: happy path, wrong fingerprint (nothing sent), expired, spent with another key, repeated with the same key after a lost reply, a claimed key used 11 minutes after the expiry (refused), a second token that ends the first claim, new token while the old agent stays connected until the switch.
- `streams` without `calls`, or with another `instance`, is refused; it closes with its `calls` session. The same process reconnecting replaces its old session at once. A clone is refused with `duplicate` and its address is reported.
- A new agent: its hello and the host's check come before the promotion. One that is incompatible, does not reach libvirt or runs on another host than the SSH host leaves the old agent, or SSH, in place.
- Calls: abort resets a read but not a change, deadline, 404, 400, 422, oversized input and result, link lost during a call, 200 calls at once.
- **A hostile agent**: the largest allowed reply of `{},`, 64 replies that never end, endless snapshots, a flood of changes, also across connections, and floods of GOAWAY, WINDOW_UPDATE and ALTSVC frames. The event loop is never blocked for more than 500 ms, memory stays bounded, a second agent's calls keep working, and the host stays out for 60 s.
- Upload: 100 MiB at 60 ms simulated delay above 10 MB/s. A duplex stream answers a small message in less than 150 ms while that upload runs. A paused stream does not stop the others; a reset is seen on both ends.
- The connections of one network do not keep an agent out, and a flood before the `hello` does not block the host.
- Feed with a slow reader. Dead peer noticed within 25 s.
- An agent is back within seconds after the orchestrator closed its link and listens again.
- The agent: identity file mode 0600 and atomic, spent token after a restart, exit code 78, stop waits for a running change. A log capture over all of this holds no token, key, `instance` or XML.

### Orchestrator

- The product path without a hypervisor, `O/libvirt/agent-process.spec.ts`: the real `LibvirtModule` with a database file issues a token, and the built agent, started from `apps/host-agent/dist` with a `FakeDaemon` on a Unix socket, enrols, serves a snapshot, survives a cut connection and an orchestrator restart (back in under 8 s, and never refused), and is refused after its host is removed. A stop waits for a running change; a second signal does not. An SSH host connected to a real SSH server on loopback is taken over by its agent. `turbo.json` builds the agent before the orchestrator's tests.
- Migration up and down on a database with a local and an SSH host: ids, names and timestamps stay; `down` gives the byte-identical older schema. `orchestrator-migrations.spec` and the released-migrations check pass.
- `O/libvirt/testing/agent-loopback.ts` starts a real authority, one `createAgentLink` and one `runAgent` per host over mTLS on 127.0.0.1:

  ```ts
  export const startAgentLoopback: (
    hosts: readonly LibvirtHost[],
    asAgent?: <T>(work: () => T) => T,      // runs what belongs to an agent's process, for a test with a clock of its own
  ) => Promise<{
    ports: LibvirtPorts;                      // routedLibvirtPorts over the remote hosts; NotFound for any other id
    events: LibvirtInventoryEventsPort;
    remote(hostId: HostId): LibvirtHost;
    cut(hostId: HostId): void;
    restore(hostId: HostId): void;
    close(): Promise<void>;
  }>;
  ```

  `libvirt-remote.contract.spec.ts` runs `describeInventoryContract`, `describeInventoryEventsContract`, `describeLifecycleContract` and `describeConsoleContract` on `ports` and `events`, with two hosts of one `InMemoryLibvirt` behind two agents.
- Through the same loopback, one test each for `apply`, `create`, `setMemoryLimits` with absent and `null` values, `setVcpus` failing as a real `MachineTuningInputError`, and an upload.
- The read model keeps its last state while the link is cut and is fresh after `restore`. A stats sample from an agent whose clock is an hour off counts as fresh.
- A host that reports a machine with an unknown state leaves the lists of the other hosts intact.
- `VirtualMachineLifecycleService`: a force-off runs while another change of the same machine hangs, a deletion with `forceOff` does too, also when libvirt answers no read of that machine, a restore still refuses both, and an overlapping start leaves the open-machine claim right.
- Creating a machine whose reply is lost keeps the address and the owner record. When the machine never appears, both are released after the create's deadline, and the owner can create again.
- A copy of a running machine's disk is refused when another host has a shut-off machine with the same UUID.
- The listener: closed without agent hosts, closed again after the last one is removed, port in use does not stop the boot.
- The authority: no keyring gives 503, a keyring that cannot open it gives `agent-link-unavailable`, and a new token then replaces it and leaves host ids and owners in place. Removing the last agent host clears the keyring guard.
- Restore clears open tokens, keeps `keyHash` and lists the agent hosts.

### Web

Specs for the add dialog in both connections (prefill, steps, expiry, connected with host name and address, command gone after close), the switch to an agent, the host page of each kind (each state, a refused duplicate, confirmation before a new command, a changed host key), the grid, the restore dialog with agent hosts, and **Force off** while another action is pending. English and Polish have the same keys. Audit records are written without the command.

### Not covered by a suite

End-to-end on a real host: add it, copy the command, see it connect; list, detail, console, upload, snapshot; restart the agent, the orchestrator and libvirtd in turn; enrol again; run the command with an image tag that does not exist and see the old agent stay; stop a QEMU process with SIGSTOP and force that machine off; remove the host. Do the add, console and switch steps with an SSH host as well. Then measure the reads of the ADR's table again and record them there.

## I. Left out of part one

- Docker, the firewall, ADB and media on remote hosts, and the split agent processes they need.
- Definitions, tuning, storage and pending changes as pushed state; they cost one round trip.
- Resuming consoles or uploads after a lost link; volume download.
- An agent host that goes back to SSH, and new host features over SSH.
- Certificate renewal; rotating a working authority from the web; changing an agent's key without a new token; several addresses per agent.
- Machines that hold a full lane as a notice on the host page: they are in the agent's log.
- A snapshot without its pools while storage does not answer: the whole snapshot fails then.
- Agent updates from the web; a package or systemd unit instead of the container; arm64.
- The local host in its own container.
- An expected-run argument on `reboot`, `reset`, `shutdown` and `forceOff`.
- A local policy file on the agent.
- Moving the pages to `/admin/hosts` (step 2 of the redesign).
