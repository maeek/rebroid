# Host agent, part one: build spec

A Rebroid **agent** runs on every libvirt host, makes the libvirt calls there and replaces libvirt over SSH completely. This spec builds step 3 of [platform-redesign.md](platform-redesign.md). [ADR-0010](../adr/0010-host-agent.md) records the decision and its reasons.

Shorthand: `O/` = `apps/orchestrator/src/`, `VM/` = `O/virtual-machines/`, `W/` = `apps/web/src/`, `H/` = `W/features/virtual-machines/hosts/`, `AD/` = `packages/libvirt-adapter/src/`, `AP/` = `packages/agent-protocol/src/`, `AG/` = `apps/host-agent/src/`, `RPC/` = `packages/libvirt-rpc/src/`.

Items marked **[test first]** were not run while designing. Their owner proves them with a small test before building on them. Items marked **[libvirt source]** come from knowledge of libvirt, not from a test: package 1 checks them in the source of libvirt 8.0 and of the newest supported release.

```text
 orchestrator                                                 libvirt host
 VM/ ── ports ── O/libvirt (routes by hostId)
                   ├─ local host ─ createLocalLibvirt ─ libvirtd (embedded, same code)
                   └─ agent host ─ createRemoteLibvirt
                                     │ AgentAccess
                      O/host-agents ─ createAgentLink ◄═ TLS 1.3 ═ runAgent ─ AG/ ─ createLocalLibvirt ─ libvirtd
                                          HTTP/2 client ───────► HTTP/2 server
```

## A. Packages and apps

| Unit | Name | Holds | Tests |
| --- | --- | --- | --- |
| `packages/libvirt-adapter` | `@rebroid/libvirt-adapter` | The adapter, its contracts, the operation table, the remote implementation | jest + ts-jest (the specs move unchanged) |
| `packages/agent-protocol` | `@rebroid/agent-protocol` | TLS, enrolment, HTTP/2 glue, X.509 writer, limits. Nothing about libvirt | `node --test` |
| `apps/host-agent` | `rebroid-host-agent` | Process life, configuration, identity file | `node --test` |
| `O/libvirt` | (stays) | Host records, persistence, Prometheus metrics, Nest module, port routing | jest |
| `O/host-agents` | (new Nest module) | Authority and agent identity storage, listener life | jest |

All three new units are private, `AGPL-3.0-or-later`, CommonJS, and use the `@rebroid/source` export condition as `packages/rfb` does. **There is no new third-party dependency.** `agent-protocol` needs `zod`. `libvirt-adapter` needs `@rebroid/libvirt-rpc`, `@rebroid/rfb`, `@rebroid/agent-protocol`, `@xmldom/xmldom`, `p-limit`, `saxes` and `zod`. `host-agent` needs both new packages, `@rebroid/core` and `zod`. Neither package nor the agent uses NestJS.

### Exports

- `@rebroid/libvirt-adapter/contracts`: every file of today's `O/libvirt/contracts` except `libvirt-hosts.port.ts` (stays in the orchestrator) and `remote-host.ts` (deleted), and the three functions of `console-socket-dirs.ts`. This entry loads no adapter code. It is all that `VM/` and `O/config` may import.
- `@rebroid/libvirt-adapter`: `createLocalLibvirt`, `createRemoteLibvirt`, `libvirtAgentService`, `libvirtOperations`, `routedLibvirtPorts`, `NetworkConfigXmlCodec`, `useAdapterLog`, and the types `LibvirtHost`, `LibvirtPorts`, `HostMetricsSink`.
- `@rebroid/libvirt-adapter/testing`: everything in today's `O/libvirt/testing`. Specs only.
- `@rebroid/agent-protocol`: one entry point.

### What moves

Move from `O/libvirt/` to `AD/` (plain `mv`: some files are not tracked yet, and nothing is staged here): `connection`, `console`, `contracts`, `definition`, `events`, `insights`, `integration`, `inventory`, `lifecycle`, `networks`, `provisioning`, `snapshots`, `storage`, `testing`, `tuning`, `xml`. Also `apps/orchestrator/integration/console` to `packages/libvirt-adapter/integration/console`, and `O/config/console-socket-dirs.ts` to `AD/contracts/`.

Stays in `O/libvirt/`: `hosts`, `persistence`, `libvirt.module.ts`, `contracts/libvirt-hosts.port.ts`, and `metrics/libvirt-metrics.ts` (the Prometheus class of `connection/libvirt-metrics.ts`; the `HostMetricsSink` interface and `noHostMetrics` move).

While moving:

- Remove `@Injectable`, `@Inject` and `OnModuleInit` from the adapter. `createLocalLibvirt` builds every service.
- Replace Nest's `Logger` by `AD/log.ts`: `adapterLogger(name)` has the methods the adapter uses today, and all of them write to the one sink set with `useAdapterLog(log: AgentLog)`. The orchestrator passes a sink over Nest's `Logger`, the agent its own.
- Replace the injected `LibvirtHostRegistry` by the interface `HostCalls` (section E). The adapter always serves exactly one host.
- The console service gets `consoleSocketDirs` as a constructor value. The `outside-mounts` check of `console-info.ts:72` always applies, because the adapter always runs next to its daemon.
- `common/map-with-concurrency.ts` stays for its other users. The adapter calls `pLimit(n).map(values, fn)`, which p-limit 7 has.
- `HostResources.collectedAt: Date` becomes `collectedAtMs: number`. It is the only `Date` in a port result, so results are plain JSON and no value codec is needed.
- Delete port methods without a production caller: `listMachines`, `blockJobInfo`, `setBlockThreshold`. The contract suite uses `readHostSnapshot` instead of `listMachines`.

Test support that cannot move as it is, rewritten in step 0:

- `InMemoryLibvirt` stays a fake of several hosts. It loses `hostsPort`, which implements an orchestrator port, and gets `hostView(hostId): LibvirtHost`, one host of the fake in the shape of section "Adapter surface".
- `O/libvirt/testing/in-memory-hosts.ts` has `inMemoryHostsPort(fake: InMemoryLibvirt): LibvirtHostsPort`. `VM/testing/{lifecycle-world,console-world}.ts` and the VM specs that use `fake.hostsPort` call it.
- `console-harness.ts` and the integration files `events`, `hosts`, `inventory` and `lifecycle` build one `createLocalLibvirt` per daemon with that daemon's `transport`, joined by `routedLibvirtPorts`. They no longer name the registry, its key classes or the host entity.

### SSH deletions (all in step 0)

`ssh-host-transport.ts`, `ssh-console-sessions.ts`, `hosts/{authorized-key,host-key-pins,host-private-keys}.ts`, their specs, `hosts/remote-hosts.spec.ts`, `integration/console-ssh.console-integration.ts`, `contracts/remote-host.ts`, `VM/console/console-ssh-hosts.spec.ts`, `RPC/ssh.ts` and its spec, the `Ssh*` errors (`RPC/errors.ts:125-165`) with their exports, the `./ssh` export and `ssh2` peer and dev dependency of `libvirt-rpc`, the SSH lines of its README and `pack-check.spec.mts`, the orchestrator's `ssh2` and `@types/ssh2`, the catalog's `@types/ssh2`, and `sshd_config` with the sshd parts of the console harness. In code: `openSession`, `openConsoleSession`, `retryNow`, `reconnectNow`, `hostConsoleStatus`, `HostConsoleStatus`, `console_forwarding_refused` (`error-codes.ts`, `console-session.service.ts`, `console-metrics.ts`, `vm-console-sessions.controller.ts`), the state `host-key-changed`, the reasons `host-key-changed` and `key_unavailable`, and the security audit checks `vm_host_key_pinning`, `vm_host_key_storage`, `vm_ssh_access`.

Keep the catalog entry `ssh2`, the override `docker-modem>ssh2` and `allowBuilds.ssh2`: dockerode needs them.

### Import rules (`.dependency-cruiser.cjs`)

| Rule | Allows |
| --- | --- |
| `libvirt-rpc-only-through-libvirt-adapter` (replaces `…-orchestrator-libvirt`) | only `packages/libvirt-adapter` |
| `rfb-only-through-orchestrator-virtual-machines` | replace the `libvirt/(console\|testing\|integration)` exception by `packages/libvirt-adapter/src/(console\|testing\|integration)` |
| `libvirt-adapter-root-only-through-its-hosts` (new) | the package root only from `O/libvirt` and `AG/` |
| `libvirt-adapter-contracts` (new) | `/contracts` from `O/libvirt`, `VM/`, `O/config` and `AG/` (the agent parses `consoleSocketDirs` with the same functions) |
| `libvirt-adapter-testing-only-from-specs` (new) | `/testing` from `*.spec.ts`, `testing/` and `integration/` |
| `agent-protocol-consumers` (new) | `packages/libvirt-adapter`, `O/host-agents`, `O/libvirt`, `AG/` |
| `agent-protocol-is-standalone` (new) | `agent-protocol` imports no workspace package |
| `orchestrator-libvirt-only-through-public-surface` | keep |
| `orchestrator-libvirt-testing-only-from-specs` | also from `testing/`, because the test worlds of `VM/` call `inMemoryHostsPort` |

Add `host-agents` to `orchestratorDomains` and `vmDomains`. Three new rules keep the direction `VM/` → `O/libvirt` → `O/host-agents`.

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

/** One libvirt host, local or behind an agent. Both factories return it, so the contract suites run on either. */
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

/** What the agent serves for this host. */
export const libvirtAgentService: (host: LibvirtHost) => AgentService;

/** Ports whose every call goes to `resolve(hostId)`, read from the first argument. Built from the operation table. */
export const routedLibvirtPorts: (resolve: (hostId: HostId) => LibvirtPorts) => LibvirtPorts;
```

`resolve` throwing becomes a rejected promise. The event order of today's connection stays a contract of `LibvirtHost`: on connect `state: connected`, then `resynced`; on loss `disconnected`, then the new state; on stop `disconnected`, then `state: disabled`.

Contract changes in `/contracts`:

```ts
export type HostKind = 'local' | 'agent';
export type HostReasonCode =
  | 'socket-missing' | 'permission-denied' | 'connection-refused' | 'connect-timeout'
  | 'connection-lost' | 'authentication-failed' | 'version-unsupported' | 'protocol-error'
  | 'agent-disconnected' | 'agent-incompatible' | 'agent-link-unavailable' | 'unknown';
export type HostState =
  | { state: 'disabled' }
  | { state: 'not-enrolled' | 'connecting' | 'unreachable' | 'unsupported'; since: Date; reason?: SafeReason }
  | { state: 'connected'; since: Date; info: HostInfo };
export interface HostAgentSummary {
  version: string;
  /** Where the connection comes from, as the orchestrator sees it. */
  address: string;
  /** The last other agent refused because this one is connected. */
  duplicate: { at: Date; address: string } | null;
}
export interface HostSummary {
  id: HostId; name: string; kind: HostKind; enabled: boolean;
  /** Null while no agent is linked, and always for the local host. */
  agent: HostAgentSummary | null;
  state: HostState;
}
export interface OpenedVnc { stream: Duplex; transport: 'local' | 'agent' }

// libvirt-error.ts: new reason `host_busy` (kind `Timeout`), "The request waited for other work on the host and was not run."
/** Whether a failed change may have run: `ConnectionLost`, `Timeout` without `host_busy`, or no adapter error, such as an abort. */
export const mayHaveRun: (error: unknown) => boolean;
// libvirt-machine-provisioning.ts: 2 min, or 2 h when a disk is copied. The adapter's deadline for `create`
export const createDeadlineMs: (blueprint: MachineBlueprint) => number;
```

`mayHaveRun` replaces both copies of `isUncertain` (lifecycle service, activity recorder). The recorder also excludes `HttpException`: Rebroid's own refusals, such as the machine limit, never reached a host. `pixelEncodingsOf` treats `'agent'` as it treated `'ssh'` (ZRLE first).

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
| `MAX_JSON_VALUES` | 100,000 | what one message may hold, counted before parsing. 200,000 blocked the event loop for about 550 ms in zod |
| `MIN_LINE_COST_BYTES` | 256 | what a feed line counts for at least, so a flood of tiny lines meets the feed limit too |
| `MAX_ENROLMENT_LINE_BYTES` | 4 KiB | one line, either way |
| `MAX_UNREAD_BYTES` | 32 MiB | unfinished replies of one session together |
| `MAX_LINE_BYTES` | 256 KiB | one feed line: a machine, network or pool |
| `MAX_FEED_BYTES_PER_MINUTE` | 16 MiB | snapshots and changes together |
| `MAX_FEED_BACKLOG_BYTES` | 8 MiB | the agent ends a feed whose reader is further behind |
| `MAX_STREAM_INPUT_BYTES` | 8 KiB | travels in a header |
| `PING_EVERY_MS` / `PING_TIMEOUT_MS` | 10,000 / 15,000 | a dead peer is gone within 25 s |

**A hostile agent must not stop the orchestrator**, which also runs devices, automations and the other hosts. So a message is counted before it is parsed: `parseMessage(bytes)` adds up the commas and opening brackets in the raw bytes, refuses more than `MAX_JSON_VALUES`, and then runs plain `JSON.parse` without a reviver. A reply with too many values is `unusable`. A session that exceeds a byte limit is ended with the refusal `misbehaved`, and its host is let in again after 60 s, so an admin can always disable the host. The agent checks a result against the same limits before it sends it and answers 422 instead, so an honest agent is never cut off for a large pool. **[test first]** the largest allowed hostile message, parsed and validated, blocks the event loop for less than 500 ms; lower `MAX_JSON_VALUES` if not.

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
- An aborted caller gets its own `signal.reason`, as today.
- **Nothing is ever retried automatically**, on either side. So there is no duplicate detection. A lost change is reported as `ConnectionLost`, and the refreshed inventory shows what happened.

### Versions

`PROTOCOL_VERSION = 1`. The orchestrator accepts `SUPPORTED_PROTOCOLS = { min: 1, max: 1 }`.

- Adding an operation, an optional argument or a result field does not change the number. An agent that lacks an operation answers 404, which is the whole capability mechanism.
- Changing or removing one, or adding a value to an enum in a result, raises the number. The orchestrator then keeps the older form until the agents of the two previous minor releases are out of support.
- Outside the range the orchestrator closes with the refusal `incompatible`; the host is `unsupported` with `agent-incompatible`.

**Refusals.** The orchestrator ends an unwanted HTTP/2 session with `goaway(NO_ERROR, 0, Buffer.from(reason))`: `unknown-host` (no record, or another key), `not-accepted` (disabled, or the feature is off), `duplicate`, `incompatible`, `no-calls` (`streams` without its `calls` session), `misbehaved`. The agent logs the reason and tries again after 30 s (`no-calls`: 1 s, `misbehaved`: 60 s).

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
- `resynced` → `change: resynced`. `readHostSnapshot` called while the listeners of that event run returns a promise for the parts that follow, without a call. It rejects with the error of the end line, or with `ConnectionLost` when the feed ends or a new `resynced` arrives. Every other `readHostSnapshot` uses the operation.
- `change` → passed on.
- A line that is not a JSON object or has too many values reaches `watch` as `undefined`, and counts as a line that fails its schema.
- An unknown `type` is skipped. A line of a known type that fails its schema ends the feed, and the host is `unreachable` with `protocol-error`.
- A feed that ended while the link is up is opened again after 1, 2, 4 … 30 s.

This needs no code for ordering or retries on either end: `VM/inventory/inventory-read-model.service.ts` asks for the snapshot as soon as it hears `resynced`, holds back changes until it has it, and builds again with a backoff when that fails, all as today. A change names the object but not its new state, so the read model reads it back, which costs one round trip.

### Streams

- **duplex**: the agent sends 200 only after `openVnc` fully succeeded, so a failure is an ordinary 422. Request body = browser to VM, reply body = VM to browser. A reset in either direction destroys both.
- **upload**: the request body is the file; the agent replies 200 or 422 after libvirt confirmed. `writeVolume` counts bytes: a body that is shorter or longer than `sizeBytes`, or is reset, deletes the partial volume and fails. The agent does this alone, so it also works when the link is gone. The adapter runs 2 uploads per host at once (section E); a third waits, and flow control holds its body back.
- Node reports a cut-off as a clean end: `stream.close(code)` sends END_STREAM first, and the reader gets `end` for a reset and for a lost connection too. So both ends reset with `stream.destroy(error)`, and both wrappers treat an `end` on a destroyed, aborted or reset stream as `AgentLinkError('lost')`. **[test first]**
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
export interface AgentAccess {
  /**
   * Lets this host's agent in until the returned function is called. The listener gets the current status at once,
   * and `connected` again, with the same session, when a duplicate was refused. The first status is `connecting`,
   * or `link-unavailable` after a failed attempt to listen; `not-enrolled` follows once the record was read.
   * Throws when the host is already accepted.
   */
  accept(hostId: string, listener: (status: AgentStatus) => void): () => void;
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
  /** Makes the enrolment key the host's key and clears the token. */
  promote(hostId: string, keyHash: string): Promise<void>;
}
export interface AgentLinkObserver {
  call(hostId: string, operation: string, outcome: string, seconds: number): void;
  refused(reason: string): void;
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
  /** One schema per argument before `signal`; its length says where the signal goes. */
  args: { [Index in keyof Args]: z.ZodType<Args[Index]> };
  result: z.ZodType<Result>;          // not for duplex and upload
  agentTime?: keyof Result;
  deadlineMs: number;
};
read(args, result, deadlineMs = 30_000); change(args, result, deadlineMs = 90_000);
```

The schemas are handwritten in `AD/operations/{args,results}.ts`. `ref` below means the port's `{hostId, uuid}`.

**Lane** and its subject are what the adapter uses (section E); the subject is the object of `ref` unless the table says otherwise. **Repeat** says what a person may do after an uncertain result. S: repeating gives the same state. G: a repeat is refused or reports an error, and does no harm. U: a repeat acts again. The code uses it nowhere; it is a column here and a comment in the table. **Secret**: input or output may hold one; it is never logged.

| Operation | Kind | Arguments after ref or host | Lane | Repeat | Deadline | Secret |
| --- | --- | --- | --- | --- | --- | --- |
| `inventory.readHostSnapshot` | read | (hostId) | events; pools on slow | S | 30 s | |
| `inventory.readHostResources`, `listNetworks` | read | (hostId) | read | S | 30 s | |
| `inventory.listStoragePools` | read | (hostId) | slow, subject `pools` | S | 30 s | |
| `inventory.listVolumes` | read | poolUuid | slow, the pool | S | 30 s | |
| `inventory.getMachine`, `getMachineXml`, `getMachineStats`, `getNetworkXml` | read | | read | S | 30 s | |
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

### Callers that change (package 3)

- `VM/controllers/libvirt-error.interceptor.ts`: `retryable: true` for `HostUnavailable` and `host_busy`, and for other `ConnectionLost` and `Timeout` only when the HTTP method is GET. `host_busy` becomes a response code.
- `VM/lifecycle/host-change-runner.ts` gets `runAtOnce(work)`: admitted as `vm_change`, but not behind any object's queue. `VirtualMachineLifecycleService.perform` uses it for `force-off` only. Every other change of a machine waits in one queue per machine, so a force-off would otherwise wait up to 10 min for the hung change it is meant to end.
- `VM/inventory/inventory-read-model.service.ts`, `readFresh`: two changes of one machine can now overlap, so a read that a later one overtook returns the later one's machine. Otherwise the slow last read of a start would claim an open-machine slot for a machine that a force-off has turned off.
- `VM/provisioning/machine-provisioning.service.ts`, `remove` with `forceOff`: check the volumes, run `perform(…, 'force-off')`, ignoring `InvalidState` for a machine that is off, and only then queue the removal, which checks again.
- The same file, `create`: a create may have run although it failed, so the owner record is written **before** `provisioning.create`. After an error without `mayHaveRun`, delete the record and release the address. Otherwise keep both and settle it once `createDeadlineMs(blueprint)` + 1 min have passed since the start, when no create can still be running: as soon as the host's snapshot is live, a missing machine means the record is deleted and the address released with `runAtOnce`. If the record cannot be stored, nothing is created and the address is released. A failed create thus stops counting against the owner's template limit after minutes. The pending cases are kept in memory; after a restart the orphan cleanup (`VM_ORPHAN_GRACE_DAYS`) is the backstop.
- The same file, `assertCloneSource`: filter `snapshotAll().machines` by `hostId` before the map by UUID. Today a machine with the same UUID on another host can hide that the source is running.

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
- **A new authority without removing hosts.** When `issueToken` finds an authority the current keyring cannot open, it deletes every `host_agents` row and the authority in one transaction and starts over: no agent can connect in that state anyway. Every agent host is then `not-enrolled` until it runs a new command. Host ids stay, so owners, tags and notes survive.
- So a **lost keyring** or a **leaked authority key** (a leaked backup without a passphrase) has one remedy: set a new keyring without the old key, restart, and run a new command on every agent host. `operations.md` says so, and that an old agent trusts the old authority until then.
- Without a keyring, creating a host answers 503 as `sealSecret` does today, and nothing is replaced. With an authority that cannot be opened, the link stays off, agent hosts are `unreachable` with `agent-link-unavailable`, and the orchestrator keeps running.
- The keyring guard in `workflow-keyring.ts:41` checks `EXISTS(SELECT 1 FROM agent_authority)` instead of `libvirt_hosts.sealedPrivateKey`. It clears when the last agent host is removed.

**Backup and restore.** Both tables are in the SQLite part, the keyring in `secrets.sealed`. A restore brings `keyHash` back as it was: agents enrolled before the backup reconnect as soon as their address leads to the restored instance, and a key replaced or a host removed since the backup is accepted again. So the restore summary lists the agent hosts, as it lists external devices and egress routes, with a text that says so (sections D and F). `clearHostLocalState` clears the three enrolment columns, so no open token survives.

### Enrolment

Token: `rbh1_` + base64url of `{"a":"<host:port>","f":"<authority fingerprint>","s":"<32 random bytes, base64url>"}`. It lives 1 hour. The database stores the SHA-256 of the secret, never the token. A new token overwrites all three enrolment columns, so an older token or claim ends at once.

1. The agent makes a key, connects with ALPN `rebroid-agent-enrol` and `rejectUnauthorized: false`, takes the self-signed certificate at the end of the chain from `getPeerCertificate(true)`, compares its SHA-256 with `f`, and closes. Nothing was sent. The server sends leaf and authority.
2. It connects again with `ca` set to that certificate and `servername: 'orchestrator.rebroid.internal'`, so Node does the full verification. That name is checked whatever address is dialled.
3. It sends `{"secret","publicKey"}` (SPKI, base64) in one line of at most 4 KiB.
4. `directory.claimToken(secretHash, keyHash)` accepts an unexpired token that was unused, or used with the **same key** (the reply was lost). The reply is `{"certificate"}` or `{"error":"invalid-token"|"unavailable"}`. An unknown, expired and used token look the same from outside; the orchestrator's log says which.
5. The agent saves its identity and connects. On the first `calls` connection of that key, before its `hello`, `directory.promote` makes it the host's key and clears the token, then the sessions of the old key are closed. This connection skips the duplicate check, or the running old agent would keep the new one out.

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

**Anonymous connections** cannot push agents out. A TCP connection counts as anonymous from its start until it passed all four checks. There are at most 32; one more closes the oldest. The enrolment line must arrive within 5 s, and the connection closes after the reply. Accepted connections need no overall limit, because each host has at most one of each kind, and at most 6 more that have not said `hello` or wait for the duplicate check. The listener takes the raw socket from the server's `connection` event and matches it to its TLS socket by remote address and port. **[test first]**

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
| The listener's port | Handshakes and one 4 KiB line | Guess a 256-bit secret; keep agents out | |

Replay has no room: TLS 1.3 without tickets or early data, and a token bound to its first key.

## D. Orchestrator

### `O/host-agents`

```ts
export const HOST_AGENTS = Symbol('HOST_AGENTS');
export interface HostAgentsPort extends AgentAccess {
  /** The agent of an accepted host while it is linked: `HostDto.agent` and what the metrics need. */
  connectedAgent(hostId: string): { version: string; address: string; duplicate: { at: Date; address: string } | null } | null;
  /** Stores a new token and overwrites an open one. Makes the authority when there is none, or none that can be opened. */
  issueToken(hostId: string, address: string): Promise<{ token: string; expiresAt: Date }>;
  /** Call after a host was removed: closes its sessions, and drops the authority and the listener when no agent host is left. */
  hostRemoved(hostId: string): Promise<void>;
}
```

| File | Role |
| --- | --- |
| `host-agents.module.ts` | Exports `HOST_AGENTS` |
| `host-agents.service.ts` | Implements the port over `createAgentLink` |
| `agent-authority.service.ts` | Creates, seals, opens and drops the authority |
| `persistence/{agent-authority,host-agent}.entity.ts`, `host-agents.repository.ts` | `AgentDirectory` over the two tables |
| `host-agent-metrics.ts` | Metrics below |

The service creates the link and starts listening, without waiting for it, at the first `accept` with an authority in place. So an installation without agent hosts opens no port, `app.module.spec.ts` is unaffected and a port in use cannot stop the boot. Until there is a link, the service answers `accept` itself: `not-enrolled` when there is no authority yet (hosts migrated from SSH), `link-unavailable` when the authority cannot be opened. The first `issueToken` makes the authority and hands the waiting hosts to the link; one that replaces the authority makes a new link. An authority without a `host_agents` row (a crash during a removal) is dropped at the start. `onModuleDestroy` closes the link.

### `O/libvirt`

`hosts/libvirt-hosts.service.ts` replaces the registry. It keeps the records and one `LibvirtHost` per record, made by the injected `LIBVIRT_HOST_FACTORY`. It implements `LibvirtHostsPort`; the merged events of all hosts are its member `inventoryEvents: LibvirtInventoryEventsPort`, because both ports have a `subscribe`.

- A host runs when `record.enabled`, the feature is on and, for the local host, `app.libvirt.localHostEnabled`. Otherwise it is stopped and `disabled`.
- The `SerialQueue` around `refresh()` stays, and a removed host is forgotten before it is stopped.
- `list()` puts the local host first, then sorts by name.
- `libvirt.module.ts` provides the 12 port tokens as members of `routedLibvirtPorts((hostId) => hosts.portsOf(hostId))`. An unknown host rejects with `NotFound`.
- `LIBVIRT_NETWORK_CONFIG_XML` is `new NetworkConfigXmlCodec()`.

`AgentStatus` → `HostState`: `not-enrolled` → `not-enrolled`; `connecting`, and `connected` until the first `host` frame → `connecting`; `disconnected` → `unreachable` + `agent-disconnected`; `link-unavailable` → `unreachable` + `agent-link-unavailable`; `incompatible` → `unsupported` + `agent-incompatible`; then what the `host` frames say. `since` is the orchestrator's time of the change.

```ts
// O/libvirt/contracts/libvirt-hosts.port.ts
export interface HostEnrolment { command: string; expiresAt: Date }
export interface LibvirtHostsPort {
  list(): HostSummary[];
  subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;
  create(input: { name: string; address: string }): Promise<{ host: HostSummary; enrolment: HostEnrolment }>;
  enrol(hostId: HostId, address: string): Promise<HostEnrolment>;
  update(hostId: HostId, input: { name?: string; enabled?: boolean }): Promise<HostSummary>;
  remove(hostId: HostId): Promise<void>;
}
```

`create` makes agent hosts only. `enrol`, `update` and `remove` on the local host fail with `Unsupported`, as today: `syncLocalHost` sets its record from the deployment setting on every refresh, so a change would be undone silently. Unknown ids fail with `NotFound`. If the token cannot be stored, `create` deletes the new host again.

### Migration `1800000021000-replace-ssh-hosts-with-agents.ts`

`up` rebuilds `libvirt_hosts` to `id, kind CHECK (kind IN ('local','agent')), name, enabled, createdAt, updatedAt`, copying every row with `ssh` → `agent`. Ids stay, so owners, tags and notes survive. Then:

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

`down` drops both tables, deletes `agent` rows (they have no address) and restores the exact table of migrations 11000, 12000 and 19000. Append it to `database/migrations/index.ts`. `find` returns `enrolmentKeyHash` until 10 minutes after `enrolmentExpiresAt`.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST_AGENT_BIND_HOST` | `0.0.0.0` | Listener address. Separate from `ORCHESTRATOR_BIND_HOST`, which the supervisor sets to loopback |
| `HOST_AGENT_PORT` | `3444` | Listener port |
| `REBROID_AGENT_PORT` | `HOST_AGENT_PORT` | The published port, added to an address without one |

Section `app.hostAgents = { bindHost, port, publicPort, image }`. `image` is `ghcr.io/maeek/rebroid/host-agent:<tag>` by the tag rule of `egressAdapterSection`; share that rule as one function. `LIBVIRT_*` variables stay for the local host.

### REST (`VM/controllers/hosts.controller.ts`, base `/virtual-machines/hosts`)

| Route | Request | Reply |
| --- | --- | --- |
| `GET /` | | `HostDto[]` |
| `POST /` | `{ name, address }` | 201 `{ host: HostDto, enrolment: HostEnrolmentDto }` |
| `PATCH /:hostId` | `{ name?, enabled? }`, at least one | 200 `HostDto`; 422 for the local host |
| `DELETE /:hostId` | | 204 |
| `POST /:hostId/enrolment` | `{ address }` | 200 `HostEnrolmentDto` |
| `GET /:hostId/resources` | | unchanged on the wire (`collectedAt` stays an ISO string) |

```ts
HostDto { id: string; name: string; kind: 'local' | 'agent'; enabled: boolean; agent: HostAgentDto | null; state: HostStateDto }
HostAgentDto { version: string; address: string; duplicate: { at: string /* ISO */; address: string } | null }
HostStateDto.state: 'disabled' | 'not-enrolled' | 'connecting' | 'connected' | 'unreachable' | 'unsupported'
HostEnrolmentDto { command: string; expiresAt: string /* ISO */ }
```

`name` keeps its rule. `address`: a host name, IPv4 or bracketed IPv6 address with an optional port, 1–255 characters, parsed with `new URL('tcp://' + address)` and without user, path or query. Gone: `public-key`, `reconnect`, `rekey`, `accept-host-key`.

`RestorePreflightWarningsDto` gets `agentHosts?: RestoreNamedDeviceDto[]`, read from the `agent` rows of the staged database by `orchestrator-staged-preparer.ts` beside `egressRoutes`.

`command` is the text of section G with the token filled in. The orchestrator builds it because it knows its image tag.

### Metrics, health, audit

- `rebroid_libvirt_host_state{host,state}` for every host; `libvirt-hosts.service.ts` reports it for agent hosts, the adapter for the local one. `rebroid_libvirt_call_duration_seconds` and `_call_errors_total` stay for the local host. `_pool_in_flight` and `_pool_queued` get a `lane` label. The two SSH console metrics go.
- New: `rebroid_agent_call_duration_seconds{host,operation,outcome}` and `rebroid_agent_refused_total{reason}`. `operation` comes from the table, so its values are bounded.
- Health and setup state keep their shape. `not-enrolled` counts as configured but not ready. The console channel status goes with SSH.
- The security audit loses its three SSH checks, and `VirtualMachinesAuditInput` its `remoteHosts`.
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
2. If a token is set and its hash is not the identity's `tokenHash`, enrol. On success replace the identity. On failure keep using the old one; without one, try again after 1 … 30 s, and after `invalid-token` every 60 s with the same message. A restart with a spent token is therefore harmless.
3. With neither, log that a token is needed and exit with code 78.
4. `createLocalLibvirt({ hostId, … }).start()`, then `runAgent({ service: libvirtAgentService(host), … })`. libvirt and the link are independent: losing one does not restart the other.

**Reconnect** after 1, 2, 4 … 30 s with full jitter; back to 1 s once a session lasted 60 s.

**Stop** (SIGTERM, SIGINT): refuse new operations with 503, close the feed and the consoles, wait up to 25 s for running changes, close libvirt, exit 0. A second signal exits at once. `docker run` gets `--stop-timeout 30`.

**Logs** name the operation, call id, outcome and duration. They never hold arguments, results, XML, tokens, keys or `instance`; libvirt's raw error text goes to this local log only, as today.

### Lanes (`AD/connection/host-lanes.ts`)

libvirtd runs 5 calls per client and then stops reading that connection, keepalive included. It cannot cancel a call. It has 20 workers by default for all clients. So calls that can wait get connections of their own.

| Lane | Connections × calls | For |
| --- | --- | --- |
| `events` | 1 × 32 | Event subscriptions, keepalive, the machines and networks of a snapshot |
| `read` | 2 × 32 | Calls libvirtd answers from its own state |
| `slow` | 2 × 2 | Reads that wait for QEMU, a guest agent or storage |
| `change` | 2 × 3 | Everything that changes something and is not named below |
| `long` | 1 × 3 | Snapshot create, revert and delete, `abortBlockJob`, creates that copy a disk, and creating, refreshing and deleting volumes for `createVolume`, `uploadVolume` and `remove` |
| `power` | 1 × 2 | Turning a machine off by force |
| uploads | 2 × 1 | The `storageVolUpload` stream, each on its own connection without keepalive (`openDedicatedClient`, which lets a third caller wait) |

That is at most 4 + 6 + 3 + 2 + 2 = **17 waiting calls**, which leaves 3 workers for fast reads and other clients such as `virsh`. An upload makes and refreshes its volume on `long`, so its own connection only carries the stream. Lanes open on first use, except `events` and `read`, and close with the host.

**One waiting call per subject and lane.** `slow`, `change`, `long` and `power` run at most one call per subject: the machine, network or pool uuid, or a fixed key for an object without one (operation table). A hung machine therefore holds at most one slot in each lane.

**A read is `read` only if it takes no job of the machine and touches no storage.** The rest goes to `slow`. Today that is the users of `slowCalls()` (insights health, tuning, storage, `storageVolGetInfo` in provisioning). These join them: `domainGetGuestInfo` and `domainInterfaceAddresses` with the agent source, `domainGetJobStats`, `storageVolGetXmlDesc` (it refreshes the volume), `storageVolLookupByPath`, and every read of storage pools, because a pool stays locked while it is refreshed **[libvirt source]**. Package 1 goes through every other call that runs as a read today by the same rule and lists the result in `host-lanes.ts`. `connectGetAllDomainStats` keeps `NOWAIT` and stays on `read`.

**`remove`** is split, because its force-off must not wait behind the call it is meant to end: look up and check on `read`, destroy on `power` when `forceOff` is set and the machine runs, undefine on `change`, then delete each volume on `long` with its pool as subject, 10 min for all of them.

```ts
export type HostLane = 'events' | 'read' | 'slow' | 'change' | 'long' | 'power';
export interface HostCallOptions {
  /** The libvirt procedure; a constant, since it is a metrics label. */
  procedure: string;
  lane: HostLane;                       // replaces `kind`. Deadline: 10 s for events, read and slow, 30 s otherwise
  subject?: string;                     // required for every lane but events and read, and to use `slow` below
  signal?: AbortSignal;
  deadlineMs?: number;                  // includes queue time
}
/** Runs one call of a read on the slow lane, for the read's subject and within its deadline. Replaces slowCalls(). */
export type SlowCall = <R>(call: (client: LibvirtClient, signal: AbortSignal) => Promise<R>) => Promise<R>;
export interface HostCalls {
  call<T>(options: HostCallOptions, fn: (client: LibvirtClient, signal: AbortSignal, slow: SlowCall) => Promise<T>): Promise<T>;
  openDedicatedClient(signal?: AbortSignal): Promise<LibvirtClient>;
}
```

`CallPool` becomes one class with `{ connections, perConnection, perSubject }` and a FIFO queue that skips entries whose subject is busy. `PoolTaskKind`, `poolSize`, `ABORTED_CALL_HOLD_MS` and the `#hold` timer go.

**A slot is free when the daemon answered**, not when the caller gave up. `libvirt-rpc` today forgets an aborted call (`connection.ts:275-280`). Change: an aborted call stays in `#pending`, marked abandoned, until its reply or the connection's end, and does not count in `#inUse()`. New export:

```ts
/** Resolves once every call started with this signal was answered or its connection closed. */
export const callsAnswered: (signal: AbortSignal) => Promise<void>;
```

The pool gives every task a signal of its own, also a slow call inside a read, and awaits `callsAnswered` of it before it releases the slot.

**The limit of this.** A slot whose call QEMU never answers stays taken until the machine is forced off or the connection closes, because the daemon's worker is taken too. So four hung machines fill `slow` and six fill `change`, for example when shared storage is gone. Then fast reads, events, lists and force-off still work, and other slow reads and changes of that host end with `Timeout` and the reason `host_busy` instead of adding to the pile. The pool logs the subjects that hold a full lane, once a minute, and `_pool_in_flight{lane}` shows it. Forcing one of the machines off frees its slots, unless the kernel cannot end its QEMU process, which only the storage coming back can solve.

`createVolume` gets a deadline of 10 min. `uploadVolume` keeps none.

## F. Web

### Pages and components

| File | Change |
| --- | --- |
| `H/add-host-dialog.tsx` | Two steps in one `ResponsiveDialog`: **Details** (name, address) and **Agent** (command, live state) |
| `H/host-enrolment.tsx` (new) | `CopyBlock` with the command, expiry as `DateTimeValue`, and the host's state. Used by the dialog and the host page |
| `H/host-access-key.tsx`, `H/host-connect-status.tsx`, BFF `hosts/[hostId]/public-key`, BFF `host-consoles`, `W/shared/contracts/virtual-machine-host-console.ts` | Delete |
| `H/host-sections.tsx` | Overview gets **Agent version** and **Agent address** and loses the console fields. Connection keeps name and enabled. New section **Agent** with the field **Rebroid address**, which a new command needs, the secondary button **New enrolment command** and a `Notice` while `agent.duplicate` is set. Key notices go |
| `H/hosts-grid.tsx`, `H/host-model.ts` | Kind `agent`, state `not-enrolled`. Console column and filter, reconnect and try-now actions go |
| `H/use-live-hosts.ts` | Poll every 3 s while a host is `connecting` or `not-enrolled`. No console query |
| `W/server/orchestrator/virtual-machines/{client,schemas,reads}.ts`, `actions/host-actions.ts` | `createHostAction({name, address})`, `enrolHostAction(hostId, address)`, `updateHostAction(hostId, {name?, enabled?})`, `removeHostAction(hostId)`. Accept, rekey and reconnect go |
| `W/shared/**` | `kind`, states and reasons in the contracts, `vm-host-health`, `host-read-status-notices`, `console-session`, `orchestrator-error` and the preview data |
| `W/hooks/use-virtual-machine-action-runner.ts`, `machine-page-client.tsx`, `raw-machines-grid.tsx`, `virtual-machine-actions.tsx` | **Force off** stays enabled while another action of the machine is pending, and the confirmation of an action closes when it is confirmed, so a hanging one does not cover the page. Everything else stays disabled as today |
| BFF `machines/[hostId]/[uuid]/force-off` (new), `W/lib/http/force-off-virtual-machine.ts` (new) | **Force off** is a POST to this route instead of a Server Action: the browser runs Server Actions one after another, so it would wait behind the one that hangs |
| Backups | `page-data.server.ts:11` tests `kind === 'agent'`; the warning about remote host keys becomes the text below. The restore dialog lists `warnings.agentHosts` beside the egress routes |
| Security audit | Remove the three checks from the client enum, presentation and messages |

Behaviour:

- The address field starts with the host name of the current page (`window.location.hostname`). It is empty for `localhost` and loopback addresses.
- The command lives in dialog or section state only. It is not cached, not in a URL and is cleared on close.
- The dialog shows which host connected and from where, and the button **Done**, as soon as the polled host is `connected`. If someone else used the token, this is where the admin sees it. Closing earlier is fine: the host page offers a new command.
- When the time is up and no new agent has enrolled, the command gives way to the expired text and **New enrolment command**.
- A command for a host that already has an agent counts as used once the host is connected with a `since` other than the one at the time of the request. Until then the page reads the hosts every 3 s.
- For a host that already has an agent, **New enrolment command** asks first with `ConfirmMutationDialog`.
- Machines of a `not-enrolled` host are unknown and use the existing stale and unknown notices.

Audit through `recordAuditEvent`, category `virtual_machine`, resource type `virtual_machine_host`: `virtual_machine_host.create`, `.enrol`, `.update` (names of the changed fields), `.delete`. Never the command.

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
| `hosts.connection.enabledDescription` | The agent of a disabled host is not let in. | Agent wyłączonego hosta nie jest wpuszczany. |
| `hosts.addDialog.description` | A Rebroid agent runs on the host and manages its libvirt. | Na hoście działa agent Rebroid, który zarządza jego libvirt. |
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
| `settingsBackups`: `remoteHostKeys` becomes `hostAgents` | The backup holds the authority that agents trust, and the keyring in it opens that authority. Agents enrolled before the backup reconnect after a restore when their address leads to this instance. | Kopia zawiera urząd certyfikacji, któremu ufają agenci, a pęk kluczy w kopii go otwiera. Agenci zarejestrowani przed utworzeniem kopii łączą się po przywróceniu, gdy ich adres prowadzi do tej instancji. |
| `settingsBackups`: restore warning `agentHost` | Host {name} returns with the agent it had at the time of the backup. An agent enrolled later needs a new command. | Host {name} wraca z agentem z chwili utworzenia kopii. Agent zarejestrowany później wymaga nowego polecenia. |

Remove the keys `hosts.accessKey`, `accessKeySection`, `keyChanged`, `keyUnavailable`, `connect`, `console`, `columns.console`, `filters.console`, `filters.anyConsole`, `kind.ssh`, the reconnect and try-now keys, the SSH and pool-size keys, `hostState.host-key-changed`, `hostReason.host-key-changed` and `key_unavailable`, and their counterparts in `errors`, `platformServices` and `platformSecurityAudit`. Generated `.d.json.ts` files are not edited by hand.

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

- `compose.yaml`: `rebroid` also publishes `"${REBROID_AGENT_PORT:-3444}:3444"`. New service `host-agent` with `profiles: [host-agent]`, image, build, platform and the three volumes. As with `egress-adapter`, it exists so the bake file finds a build and an operator can pull the image.
- `compose.proxy.yaml`: add `"${REBROID_AGENT_BIND_ADDRESS:-0.0.0.0}:${REBROID_AGENT_PORT:-3444}:3444"` to its `!override` list. Agents speak TLS with client certificates, so a proxy must pass this port through without ending TLS.
- `compose.test.yaml`: add `"${TEST_AGENT_PORT:-3445}:3444"`, and set `REBROID_AGENT_PORT` to the same port, so the enrolment command names it.
- `deploy/app/Dockerfile`: copy the two new packages into `orchestrator-deps` and `orchestrator-build` and build them after `rfb`, `agent-protocol` before `libvirt-adapter`. `EXPOSE 3102 3443 3444`.
- `docker-bake.hcl`: add `host-agent` to the matrix.
- `check-compose-wiring.mjs`: two published ports of `rebroid`, the host agent's service, profile, image and mounts, `REBROID_AGENT_PORT`. Production still mounts no libvirt directory into `rebroid`.

**CI and release**

- `checks.yml`: `image-host-agent.output=type=cacheonly` in `release-images`, and the comments that count images. The libvirt and console jobs run in `@rebroid/libvirt-adapter`; change `scripts/test-libvirt-adapter.mjs:54`, `scripts/test-console-integration.mjs:28` and the job's `context` and `file`. The harness runs `virsh` through `docker exec` or the RPC client instead of SSH.
- `.github/dependabot.yml`: `/apps/host-agent`. `SECURITY.md:36` and `CONTRIBUTING.md:307`: the new image, whose first GHCR publish a person makes public.
- `knip.json`, `turbo.json` and the root scripts: the new workspaces (step 0).

**Docs**: `deployment.md` (add a host, port 3444, proxy, SELinux; the SSH part goes), `configuration.md` (the three variables, the agent's five, and the missing `LIBVIRT_*` ones), `operations.md` (update, new command, a host that stays unreachable, a refused second agent, moving an instance; after a restore: hosts enrolled again or added since the backup need a new command or adding, removed ones removing; a lost keyring or a leaked backup: the remedy of section C), `user-guide.md:65-69`, `compatibility.md`, `SECURITY.md` (the table of section C in short), `GLOSSARY.md` (Agent; Host without SSH), `CONTRIBUTING.md` (packages, tests), `AGENTS.md` (when code becomes a package, and that `libvirt-rpc` has no transport subpaths any more), ADRs 0003, 0006 and 0007 (their parts about SSH), `libvirt-rpc/README.md`, `CHANGELOG.md`. Several have uncommitted edits: build on them.

## H. Work packages

| # | Package | Owns | Starts |
| --- | --- | --- | --- |
| 0 | Move | everything in section A, all root configuration (below) | first, one person |
| 1 | Adapter | `packages/libvirt-adapter`, `packages/libvirt-rpc`, `scripts/test-libvirt-adapter.mjs`, `scripts/test-console-integration.mjs` | after 0 |
| 2 | Protocol, agent, image | `packages/agent-protocol/src`, `apps/host-agent/{src,Dockerfile}`, `deploy/**` (compose files, `docker-bake.hcl`, app `Dockerfile`), `.github/**`, `scripts/check-compose-wiring.mjs` | after 0 |
| 3 | Orchestrator | `O/**`, `packages/orchestrator-contracts`, `docs/configuration.md`, `apps/orchestrator/.env.example` | after 0; the loopback tests after 1 and 2 |
| 4 | Web | `apps/web/**`, `docs/user-guide.md` | at once, against the shapes of D |
| 5 | Close | the other docs, `AGENTS.md`, `SECURITY.md`, ADRs 0003, 0006 and 0007, `CHANGELOG.md`, the end-to-end run | after 1–4 |

### 0. Move (owner of package 1)

- The three workspaces with manifests, tsconfigs, lint and test configuration, and the lockfile. `knip.json`, `turbo.json` (a `#test` entry that depends on `build` for each package tested from `dist`), `package.json` scripts, `.dependency-cruiser.cjs` and `scripts/check-package-boundaries.mjs`. Nobody else edits these files.
- `AP/`: `types.ts` with every type of section B, `limits.ts`, and the exported functions as stubs that throw. Packages 1 and 3 compile against them.
- `AD/operations/libvirt-operations.ts` with the `kind` of every method, and `routedLibvirtPorts` built from it. Package 1 adds the schemas and deadlines to the same record.
- The move with its test support, the import rewrite in `VM/`, `O/config` and `O/security-audit`, the SSH deletions, the contract changes and the import rules.

The orchestrator then runs only the local host; host REST keeps `GET`, `PATCH`, `DELETE` and `resources`; the state and kind enums already have their final values. The migration is not registered yet: until package 3 does that, the entity ignores the old columns. The factory answers `null` for a host that is not local, so a stored SSH host is listed as an agent host that is `not-enrolled` (or `disabled`), and its calls fail with `HostUnavailable`. The generated contract in `packages/orchestrator-contracts` follows these routes; package 3 adds the two missing ones.

*Accept:* typecheck, lint, `pnpm boundaries`, `packages:check`, `libvirt-rpc:check`, knip, orchestrator and adapter tests pass, and the integration files compile. Nothing but migrations and dockerode's dependency still names the SSH transport.

### 1. Adapter

Lanes and `callsAnswered`; `args`, `results` and deadlines in `AD/operations`; `createRemoteLibvirt`, `libvirtAgentService`; the split of `remove`; the byte count in `writeVolume` and its use of `long`. `createRemoteLibvirt` is tested against a fake `AgentAccess`.

*Accept:*

- A fake daemon that never answers one machine: reads, changes and `forceOff` of nine others finish within their deadlines; the hung machine holds one slot per lane, also after its callers timed out; with uploads running there are at most 17 waiting calls and never 5 on one connection.
- On that machine, `forceOff` and `remove` with `forceOff` succeed while a change hangs.
- As many hung machines as `slow` and `change` have slots: lists, details, events and force-off still work, others fail with `host_busy`, and a force-off frees the slots.
- A late reply frees the slot; a closed connection frees all.
- `libvirt-operations.spec.ts`: every table entry accepts a valid sample of its arguments and result and returns the result unchanged; it refuses a wrong type, an extra argument property and an oversized string. A malformed UUID and an out-of-range number pass the schema and fail in the adapter as they do locally. Every `*AtMs` field of a result is either an `agentTime` or on the list of stored times.
- `routedLibvirtPorts` covers every method.
- The feed: a change between the parts of a snapshot reaches the listener; an end line with an error, a second `resynced` and a lost link each reject the pending snapshot.
- Upload with too few bytes, too many bytes and a reset leaves no volume.
- The integration and console suites pass against the real daemon.

### 2. Protocol, agent, image

*Accept (`node --test`, real TLS sockets on loopback):*

- `x509.spec`: Node's `X509Certificate` reads every profile, `verify` and `checkIssued` hold, and a real TLS 1.3 handshake succeeds in both directions. Dates before and after 2050.
- Refused: no certificate, no ALPN value, another authority, a forged signature, a wrong key for the id, two SANs, an unknown or not accepted host, an agent certificate used as the server, a pushed stream.
- 40 idle anonymous connections do not keep an agent out; an enrolment without a line ends after 5 s.
- Enrolment: happy path, wrong fingerprint (nothing sent), expired, spent with another key, repeated with the same key after a lost reply, a claimed key used 11 minutes after the expiry (refused), a second token that ends the first claim, new token while the old agent stays connected until the switch.
- `streams` without `calls`, or with another `instance`, is refused; it closes with its `calls` session. The same process reconnecting replaces its old session at once. A clone is refused with `duplicate` and its address is reported.
- Calls: abort resets a read but not a change, deadline, 404, 400, 422, oversized input and result, link lost during a call, 200 calls at once.
- **A hostile agent**: the largest allowed reply of `{},`, 64 replies that never end, endless snapshots, a flood of changes. The event loop is never blocked for more than 500 ms, memory stays bounded, a second agent's calls keep working, and the host stays out for 60 s.
- Upload: 100 MiB at 60 ms simulated delay above 10 MB/s. A duplex stream answers a small message in less than 150 ms while that upload runs. A paused stream does not stop the others; a reset is seen on both ends.
- Feed with a slow reader. Dead peer noticed within 25 s.
- The agent: identity file mode 0600 and atomic, spent token after a restart, exit code 78, stop waits for a running change. A log capture over all of this holds no token, key, `instance` or XML.
- `docker buildx bake --print release` lists the image; the wiring check passes.

### 3. Orchestrator

*Accept:*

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
- `VirtualMachineLifecycleService`: a force-off runs while another change of the same machine hangs, a deletion with `forceOff` does too, a restore still refuses both, and an overlapping start leaves the open-machine claim right.
- Creating a machine whose reply is lost keeps the address and the owner record. When the machine never appears, both are released after the create's deadline, and the owner can create again.
- A copy of a running machine's disk is refused when another host has a shut-off machine with the same UUID.
- The listener: closed without agent hosts, closed again after the last one is removed, port in use does not stop the boot.
- The authority: no keyring gives 503, a keyring that cannot open it gives `agent-link-unavailable`, and a new token then replaces it and leaves host ids and owners in place. Removing the last agent host clears the keyring guard.
- Restore clears open tokens, keeps `keyHash` and lists the agent hosts.
- OpenAPI regenerated and `openapi:check` passes.

### 4. Web

*Accept:* specs for the dialog (prefill, both steps, expiry, connected with host name and address, command gone after close), the host page (each state, a refused duplicate, confirmation before a new command), the grid, the restore dialog with agent hosts, and **Force off** while another action is pending; en and pl have the same keys; skeleton previews updated; checked by hand in Firefox on desktop and phone width; audit records written without the command.

### 5. Close

End-to-end on a real host: add it, copy the command, see it connect; list, detail, console, upload, snapshot; restart the agent, the orchestrator and libvirtd in turn; enrol again; run the command with an image tag that does not exist and see the old agent stay; stop a QEMU process with SIGSTOP and force that machine off; remove the host. Then measure the reads of the ADR's table again and record them there. Run `pnpm check` and the two integration scripts.

## I. Left out of part one

- Docker, the firewall, ADB and media on remote hosts, and the split agent processes they need.
- Definitions, tuning, storage and pending changes as pushed state; they cost one round trip.
- Resuming consoles or uploads after a lost link; volume download.
- Certificate renewal; rotating a working authority from the web; changing an agent's key without a new token; several addresses per agent.
- Machines that hold a full lane as a notice on the host page: they are in the agent's log.
- A snapshot without its pools while storage does not answer: the whole snapshot fails then, as today.
- Agent updates from the web; a package or systemd unit instead of the container; arm64.
- The local host in its own container.
- An expected-run argument on `reboot`, `reset`, `shutdown` and `forceOff`.
- A local policy file on the agent.
- Moving the pages to `/admin/hosts` (step 4 of the redesign).

## J. SSH hosts stay, not recommended

Decided on 2026-12-22, after the sections above were written. Where they say that SSH goes, this section wins.

A host has one of three kinds: `local`, `agent` or `ssh`. The agent is the default and the recommended way. SSH stays for hosts where no agent can run, and the web says it is not recommended.

- **One adapter.** An SSH host is `createLocalLibvirt` in the orchestrator with an SSH `transport` and an SSH way to open console sockets. Lanes, ports, events and contracts are the same. There is no second implementation of any operation.
- **SSH code is an entry point of its own:** `@rebroid/libvirt-rpc/ssh` as before, and `@rebroid/libvirt-adapter/ssh` with the transport and the console sessions. The package root, `/contracts` and the agent never load it or `ssh2`. An import rule keeps it so: only `O/libvirt` imports it.
- **What returns, from `git show 7f4c26f2e:<old path>`,** adapted to the new structure: the SSH transport, console sessions, key generation and sealing, host key pins and their confirmation, authorized key line, re-key, reconnect, the state `host-key-changed` with its reasons, `console_forwarding_refused`, the console status of SSH hosts, the three security audit checks, the REST routes and web parts for keys, and all of their tests and the SSH integration test. Not `poolSize`: lanes replace it.
- **Database.** The migration keeps `ssh` rows and their columns as they are, drops `poolSize`, allows the three kinds and adds the two agent tables. No host is converted. The keyring guard covers sealed SSH keys and the agent authority.
- **From SSH to an agent.** An enrolment command can be created for an SSH host too. The host stays on SSH until the first `calls` connection of the new key; that promotion makes it an `agent` host and clears its SSH columns, in one transaction. Its id stays, and with it owners, tags and notes. An `agent` host does not become an SSH host.
- **REST.** `POST /` takes `{ kind: 'agent', name, address }` or `{ kind: 'ssh', name, address, port?, username, hostKeyFingerprint? }`, and answers with an enrolment or a public key. `HostDto` gets `ssh: HostSshDto | null` beside `agent`. `PATCH` accepts the SSH fields for an SSH host only. `public-key`, `rekey`, `reconnect` and `accept-host-key` answer 422 for other kinds.
- **Web.** The add dialog starts with the connection: **Agent**, selected, and **SSH**, whose description says: "Not recommended. Slower, and some features need an agent." An SSH host's page shows the same in a `Notice` with the secondary button **Switch to an agent**, which leads to the enrolment command. The grid shows the kind.
- **New host features may be agent only.** SSH keeps what it does today and gets fixes, but later work such as containers on other hosts and remote desktop relays does not have to support it. Such a feature answers `Unsupported` for an SSH host.
