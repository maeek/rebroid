# Contributing

This guide covers the architecture, local development, checks and releases. To run Rebroid, see the [deployment guide](docs/deployment.md). Repository conventions for coding agents are in [AGENTS.md](AGENTS.md).

## Architecture

The `rebroid` service runs edge, web and the orchestrator in one container; the other boxes are their own services.

```text
browser ──HTTPS──▶ edge (nginx)
                    ├─▶ web ──────────────▶ orchestrator ──▶ container engine socket
                    │   console + BFF          │                ├─ ReDroid containers
                    ├─▶ display-sidecar ◀──────┤                ├─ gapps-patcher jobs
                    │   (virtual devices)      │                └─ egress-adapter (in VPN containers)
                    │                          ├─▶ firewall-agent (Unix socket, host network)
                    ├─▶ external-adb ◀─────────┤
                    │   (USB/TCP devices)      └─▶ ocr-sidecar
                    └─▶ orchestrator (workflow events, container terminal)
```

| Path                   | Stack                      | Role                                                                                                  |
| ---------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/web`             | Next.js, SQLite            | Console UI, accounts, sessions, permissions and the backend-for-frontend to other services.           |
| `apps/orchestrator`    | NestJS, TypeORM, SQLite    | Device lifecycle through the container engine, workflows, schedules, webhooks, AI, settings.          |
| `apps/display-sidecar` | NestJS, Go (Pion)          | ADB and scrcpy capture, WebSocket and WebRTC streaming, input. Also runs as the external ADB broker.  |
| `apps/firewall-agent`  | Node.js                    | Applies per-device outbound rules with iptables or nftables on the host.                              |
| `apps/ocr-sidecar`     | Python, FastAPI, PaddleOCR | Text recognition for workflows and the AI agent.                                                      |
| `apps/gapps-patcher`   | Shell, Python              | Unprivileged worker that assembles Google Play packages.                                              |
| `apps/egress-adapter`  | Shell                      | Forwards an egress gateway's traffic out of its VPN container's tunnel, never out of Docker networks. |
| `deploy/edge`          | nginx                      | TLS termination and routing.                                                                          |
| `deploy/app`           | Dockerfile, Node.js        | The app image and its supervisor: orchestrator, web and edge in one container, or the firewall agent. |
| `packages/*`           | TypeScript                 | Shared code in `@rebroid/core`, standalone protocol libraries and generated, type-only API contracts. |

### Images and services

Four images are published: `app`, `display-sidecar`, `ocr-sidecar` and `egress-adapter`. The `app` image runs the `rebroid` service: [`supervisor.mjs`](deploy/app/supervisor.mjs) starts the orchestrator as root, then web as the unprivileged `rebroid` user and nginx, whose request workers run as that user, each once the previous one is healthy, and stops the container when any of them exits. Before starting them it applies a restore scheduled from the console with `rebroid-app restore --pending`, and `SIGUSR2` restarts all three in place; `pnpm test:supervisor` covers both. They talk over loopback, where web and the orchestrator listen; other containers reach web only through nginx's internal listener on port 3102, which forwards viewer authorization. Web keeps its data in `/app/web-data`; the orchestrator's state stays root-only. The same image runs `firewall-agent` with `rebroid-app firewall-agent`. `external-adb` runs the `display-sidecar` image. The orchestrator builds the `gapps-patcher` worker image from source on first use. It pulls the `egress-adapter` image, tagged with its own release (`latest` for other builds), and refuses one whose `com.rebroid.egress-adapter.version` label differs from the one it expects; `EGRESS_ADAPTER_IMAGE` names another image. `compose.yaml` lists the adapter as a build-only service behind the `egress-adapter` profile, so Bake and the offline export pick it up and `up` never starts it.

Keep a service separate only when it needs different privileges or networks: the firewall agent needs the host network, devices can reach `display-sidecar`, and `external-adb` reaches the LAN and USB. `firewall-agent`, `external-adb` and `ocr-sidecar` are optional. Each is connected by one environment variable on the `rebroid` service and has no built-in default, so a deployment without the service reports its feature as unsupported. Nothing else may depend on an optional service at start-up; `pnpm test:compose` removes all three and checks that the stack still resolves. Operator settings need no Compose lines: every service reads the optional `deploy/.env` through `env_file`, so `compose.yaml` sets only wiring the defaults cannot cover. The test stack reads that file too.

Services authenticate to each other with a shared secret that the orchestrator generates in the `shared-secrets` volume. Browsers talk only to the edge: ordinary requests go through `web`, while viewer media, workflow event streams, terminals and backup file transfers (`/backups/transfer/`) are routed directly to the owning service after `web` authorizes them.

### Shared code

`packages/core` (`@rebroid/core`) holds framework-neutral code shared by the apps, grouped into `android`, `automation` and `firewall`. Import it through public subpaths such as `@rebroid/core/automation/definition`; the package's `exports` map blocks internal modules. Type checks, the web build and the web and orchestrator tests resolve its TypeScript source through the `@rebroid/source` export condition, so they need no package build. Node service builds, the display sidecar and firewall agent tests, and the images run its compiled `dist`, which `pnpm build` produces first.

A standalone protocol library, such as a client for an external service's wire protocol, gets its own package instead. It contains no Rebroid concepts (no NestJS, Rebroid logging, configuration, failure codes or feature flags), depends on as little as possible, owns its tests, and uses the same `exports` map and `@rebroid/source` condition as `@rebroid/core`. Its licence follows its upstream when it is derived from upstream files: a package generated from LGPL protocol definitions is LGPL-2.1-or-later. Exactly one app consumes it (`pnpm packages:check` enforces it): that app's module adapts it to Rebroid and translates its errors.

Keep a standalone package publishable, even while it stays `private`. Its `build` writes only the library to `dist/`. Its tests compile separately, to `test-dist/`. A `files` list and `publishConfig.exports`, which drops the `@rebroid/source` condition, decide what a tarball holds. A dependency that only one transport or feature needs goes on its own export subpath, as an optional peer dependency that the consuming app installs itself: `@rebroid/libvirt-rpc/ssh` and `ssh2`, for example. `pnpm libvirt-rpc:check` packs `@rebroid/libvirt-rpc` and fails if the tarball ships tests, sources or tooling, or keeps workspace-only versions. The package supports Node 20 and newer, and CI runs its compiled tests on Node 20, 22 and 24.

### Egress gateways

An egress gateway routes a device's internet traffic through a VPN container the operator runs; the [operator guide](docs/egress-gateways.md) describes it from the outside. The device keeps its own per-app network, so ADB, the display sidecar and the firewall still reach it at its own IP. Gateway assignment is a firewall policy change and follows the firewall invariants in [AGENTS.md](AGENTS.md#runtime-invariants).

- **Orchestrator `egress-gateways` module** owns gateway records and exports `EGRESS_GATEWAYS`. Its supervisor finds each VPN container by name through Docker events, creates the gateway's egress network (bridge `rbeg<slot>`, IPv6 off), attaches the container at a fixed IP, runs the adapter in the container's network namespace and polls its health to derive the gateway state. A replaced container is reported to web's internal events route for the audit log. Availability needs both feature flags, the `HOST_BRIDGE_NETWORKING` capability and the firewall agent's `egressRouting` health.
- **Docker module** exposes `DOCKER_EGRESS_NETWORKS` and `DOCKER_EGRESS_ADAPTER`. Per-app networks are created with a pinned subnet whose dynamic range is the upper half, so the device's fixed IP, the first host, is never taken by other attachments.
- **Network policy** adds the `egress` section of `@rebroid/core/firewall/policy` (gateway IP, egress and source bridges, route table) to a routed device's policy, also for Unrestricted devices, and fails closed when the gateway can't be resolved. A routed device with a fixed IP gets its full policy before its container starts. `AndroidAppsEgressRouteService` changes a route inside the per-app policy gate.
- **Firewall agent** installs, per routed policy, two ip rules (priorities 15200 and 15201) and a route table in 52000 to 52999 with a default via the gateway and an unreachable fallback, plus an `RB_EG_` chain that drops traffic not leaving through the egress bridge (local destinations excepted) and DNS to anything but the gateway, an INPUT drop for DNS to the host and an IPv6 drop. Rules and routes are tagged with routing protocol 210, and the agent only removes or compares tagged entries, so other tools' entries in those ranges are left alone. A reconcile removes stale routing, commits the iptables rules, then adds routes, so every partial state fails closed; a 30-second check restores routing that something else removed. Hosts that never had routed policies (tracked in the agent's state file) skip the routing and ip6tables reads, and a host without IPv6 has nothing to drop. A missing egress bridge leaves only the unreachable route. The nftables adapter reports routing unsupported on Docker's nftables backend, whose network isolation it can't override.
- **[`apps/egress-adapter`](apps/egress-adapter/README.md)** forwards from the egress network into the tunnel and never into Docker networks, masquerades, clamps the TCP MSS and keeps its rules in place against the VPN's own firewall.
- **Automations** switch a route for one run with `container.network.setEgressGateway`. A restore record in `automation_run_egress_restores` is written before the switch and applied on finish, cancel and restart recovery; a backup restore applies unapplied records in the staged database.
- **Web** has the gateway admin page under Networking, the Internet route section of the device Network tab and the create form, with DTOs in `apps/web/src/shared/contracts/egress-gateways.ts`.

Changes to the adapter's rules, the agent's routing rules, their install and removal order, or the health check need the adapter's [manual verification](apps/egress-adapter/README.md#manual-verification) on a native Linux host.

### Virtual machines

Virtual machines run on libvirt hosts, beside devices and not behind a shared backend interface. Two orchestrator modules own them:

- **`libvirt`** is the adapter. It alone imports `@rebroid/libvirt-rpc` and handles libvirt XML and error numbers. Its `contracts` folder speaks Rebroid's language (hosts, machines, networks, storage), never libvirt domains.
- **`virtual-machines`** is the domain and depends only on those contracts. Its own `contracts` folder holds what other modules may use later.

`packages/rfb` (`@rebroid/rfb`) is the standalone RFB (VNC) library: the client and server handshakes, a streaming client-message parser and filter, and an in-memory fake server under `@rebroid/rfb/testing`. Only `virtual-machines` and the console integration suites in `libvirt/integration` import it (the VM test helpers plug its fake server into the in-memory libvirt fake through `useVncEndpoints`).

`pnpm boundaries` enforces the rules:

- Outside `libvirt`, code imports only `libvirt/contracts` and `libvirt.module.ts`. Type-only imports are exempt, as for `docker`.
- Neither module imports device code (`android-apps`, `apk`, `docker`, `docker-maintenance`, `device-runtime`, `container-images`, `egress-gateways`, `network-policy`, `display-sidecar-adb`), and device code never imports them.
- Both modules are in the cross-module persistence rule, so no module reads another's tables or entities.

Platform modules (scheduled tasks, health) don't import domain modules. Each domain registers its scheduled-task actions and health checks through a small contribution port the platform module owns. The one shared concept is the owner's open-machine limit: a platform ledger module sums counters that `android-apps` and `virtual-machines` register, inside the reservation transaction. Neither domain reads the other's tables.

`feature.virtual-machines` is owned by `virtual-machines`, runtime-controlled, off by default and `block_new`. It is supported while the local host is enabled or a remote host exists. For the local host set `LIBVIRT_LOCAL_HOST_ENABLED=true` and mount the host's libvirt socket directory into the `rebroid` container at `LIBVIRT_SOCKET_DIR` (default `/var/run/libvirt`, an absolute path); the orchestrator validates both at startup. The registry reports remote hosts through `FeatureFlagsService.registerSupportSource` and `refreshSupport`.

**Hosts and connections.** The `libvirt_hosts` table holds the host records; the local host has the fixed id `local`, is created while the config enables it and keeps its record, and so its id, when the config turns it off. `LibvirtHostRegistry` (`libvirt/hosts`) owns one `LibvirtHostConnection` per host and implements the read side of `LibvirtHostsPort` (`LIBVIRT_HOSTS`). Turning the feature off closes every connection and calls then fail with `HostUnavailable`; turning it on connects every enabled host. Each connection has an event connection and a call pool (3 connections by default, at most 4, set by the record's `poolSize`), at most 4 calls in flight per connection and one FIFO queue per pool. Every call goes through `runHostCall` (`libvirt/connection/host-call.ts`): a 10 s read or 30 s lifecycle deadline that includes queue time, the caller's abort signal, errors mapped to the closed `LibvirtAdapterError` kinds and the raw detail written to the log only. Connecting reads the hostname, libvirt and QEMU versions and whether KVM exists, and puts a host below libvirt 8.0 or QEMU 6.2 into `unsupported`. Failed hosts retry with backoff from 1 s to 30 s, each with a 10 s connect deadline.

**Remote hosts (ADR-0006).** `ssh` host records add address, port, user, the pinned host-key fingerprint, the public key and the private key sealed with the workflow keyring (`sealSecret`, context `['libvirt-host', <hostId>, 'ssh-private-key']`, opened per connection attempt in `SshHostTransport`). The routes live in `virtual-machines` (`/virtual-machines/hosts`) and call the admin operations of `LibvirtHostsPort`; the BFF limits them to admins. They are deliberately not behind `RequiresFeature`, because the feature is supported only once a host exists. The first connect reads the presented key with a probe (`connectSsh` needs a pin, so the transport offers a fingerprint no key has and takes the presented one from the mismatch error before any authentication) and pins it unless the admin supplied a fingerprint; a later mismatch is `host-key-changed` until an admin accepts the new one. Re-keying stores a pending pair that replaces the current one after the first successful connect with it. The keyring provisioning guard (`workflow-keyring.ts`) counts sealed host keys, so a missing keyring is never regenerated while they exist.

Code in `libvirt/` plugs into this through three seams:

- **Transport.** A `HostTransport` opens one handshaken client; everything else is shared. `LIBVIRT_HOST_TRANSPORTS` binds the factory that picks the transport for a host record, and a transport can throw `HostConnectError` to decide the host state itself, such as `host-key-changed`.
- **Hooks.** `HostConnectionHooks.add` takes `subscribe` (runs on every connect of the event connection, before the host is `connected`), `connected` (right after, so pool reads work) and `disconnected`. Inventory events subscribe in the first, resync and emit `resynced` in the second and emit `disconnected` in the third.
- **Calls.** `LibvirtHostRegistry.call(hostId, { procedure, kind, signal }, (client, signal) => ...)` runs a pooled call, and `registry.connection(hostId).openDedicated()` opens a short-lived connection for streams.

**Console transport.** `LibvirtConsoleService` (`libvirt/console`, bound to `LIBVIRT_CONSOLE`) reports a machine's console info and opens a byte stream to its VNC server. The live XML is read with libvirt's secure flag, so the port sees a `passwd` and reports only `passwordSet`, and the inactive XML tells `restart-required` from `setup-required`; the socket path is always the one in the live XML. On the local host the path must lie under `LIBVIRT_CONSOLE_SOCKET_DIRS` (default `/var/lib/libvirt/qemu` while the local host is enabled), both as written and after resolving symlinks, and the orchestrator container mounts that directory read-only at the same path (the test stack override does). A stream is opened only after the domain id still matches the run the caller named, with a 5 s connect deadline, and the id is checked again after connecting. On an SSH host the path from the live XML is opened as a `direct-streamlocal` channel on the host's one console SSH session (`SshConsoleSessions`, opened through the host transport's `openSession` with the host's key and pin, shared by every channel, closed 60 s after the last one); a channel the host's sshd refuses is `Denied` with `reason: 'console_forwarding_refused'`, recorded per host with its time for health (`hostConsoleStatus`) and for the mint's 502. The path is the host's live XML, used as is (ADR-0007). The public-key responses of a remote host carry `authorizedKey` and `suggestedSshdConfig`, a `Match User` block for the host's SSH user offered as optional hardening, since it can't close local TCP forwarding without also refusing console channels (`libvirt/hosts/authorized-key.ts`, which refuses a user name the host DTO would not accept). `InMemoryLibvirt.consolePort` answers with the same policy (`deriveConsoleInfo`) over scripted data and hands out stub `Duplex` pairs, or whatever `useVncEndpoints` plugs in; `describeConsoleContract` is the shared suite for the fake and a real daemon.

**Console setup.** `LibvirtConsolePort.setUpConsole` reads a persistent machine's inactive XML with libvirt's secure flag (so a `passwd` survives the define), edits it with `editConsoleXml` (`libvirt/console/console-setup-xml.ts`, pure, over `XmlDocument`) and defines the result with flags 0 unless nothing changed. The edit changes only the first VNC graphics (a listen that is not a socket becomes one `<listen type='socket'/>` and the `listen`, `port`, `autoport`, `websocket` and `socket` attributes go; an existing socket listen and its path stay, and the `listen`, `port`, `autoport` and `websocket` attributes beside it go; `sharePolicy` becomes `force-shared`; the graphics is added when missing), a USB tablet when no tablet exists, and a `qemu-vdagent` channel when the host has libvirt 8.4 and QEMU 6.1 (`vdagentSupported`, the same rule `getConsoleInfo` reports `host-too-old` with) and no channel owns `com.redhat.spice.0`. A transient machine answers `Unsupported`. The result is `appliesAt`: `next-start` when it defined something or a running machine still runs the old graphics, `already` otherwise; nothing restarts a machine. `VmConsoleService` (`virtual-machines/console`) serves `GET .../machines/{uuid}/console` (the info as `MachineConsoleInfoDto`, without the socket path, with `hasPassword`) and `POST .../console/setup` (`{appliesAt}`) from `VmConsoleController`, behind the feature flag. Setup runs through `VirtualMachineLifecycleService.runExclusive`, the one place that scopes (owner or `all`), admits as `vm_change`, queues per machine and journals; it is reported as the audit action `virtual_machine.console_setup` with `appliesAt` in the details.

**Keyboard layout.** `@rebroid/rfb/keyboard` holds the layout tables (`us`, `gb`, `de`, `fr`, `es`, `it`, `pl`, `se`, `ch-de`) and `planText(text, layout)`, which returns the key strokes (a `KeyboardEvent.code` with Shift and AltGr, or a dead key and its base key) and the runs no key produces. The tables in `packages/rfb/src/keyboard/layouts` are generated by `packages/rfb/scripts/generate-keyboard-layouts.mts` from xkeyboard-config's symbols, the keysym names and libX11's Compose table (see its README for the download paths); their notices are in `THIRD_PARTY_NOTICES.md`. A machine's layout is the nullable `keyboardLayout` column of `virtual_machine_metadata` (null is `us`; a value the tables no longer have also reads as `us`). `PUT .../machines/{uuid}/console/settings { keyboardLayout }` goes through `VmConsoleService` to `MachineMetadataService.setKeyboardLayout` (owner or `all`, a connected host's snapshot, 400 for an unknown layout, no activity entry), and `GET .../console` reports it.

**Inventory events.** `LibvirtInventoryEvents` (`libvirt/events`, bound to `LIBVIRT_INVENTORY_EVENTS`) turns each host's libvirt events into `InventoryChange`s: `{ hostId, kind, uuid, change }` for machines, networks and storage pools, plus `resynced` and `disconnected` per host. It subscribes on every connect of the event connection (domain lifecycle, reboot, device added and removed, metadata change, agent lifecycle; network lifecycle; storage pool lifecycle and refresh), emits `resynced` right after the host is `connected` and `disconnected` when its event connection ends. The mapping of libvirt event types and details to `change` is documented in `inventory-event-mapping.ts`; events it does not know are skipped. A subscription that overflows its buffer closes the event connection, so it behaves like a reconnect. Each subscription is read on its own, so changes of one burst are held until the next `setImmediate` and emitted in the order the connection received them (`eventSequence` from `@rebroid/libvirt-rpc`). That keeps libvirt's order per host. The event half of the adapter contract is `describeInventoryEventsContract` in `libvirt/testing`, run against two daemon containers by `integration/events.integration.ts`.

**Inventory reads.** `LibvirtInventoryService` (`libvirt/inventory`, bound to `LIBVIRT_INVENTORY`) lists and reads machines, networks, storage pools and volumes through the call pool and returns the plain types in `libvirt/contracts`. A volume is identified by its pool's UUID and its name. Machine XML is fetched with flags 0 and never with libvirt's secure flag, so console passwords stay out of it. A machine, network, pool or volume whose XML does not parse is still listed, with its identity and state and a `warning`. XML is parsed with `@xmldom/xmldom` through `libvirt/xml/xml-document.ts`, which refuses any document type declaration (libvirt never writes one, so no entity is ever defined or expanded), and keeps comments, attribute order and unknown elements when a document is written back. The summaries read only the elements the contracts need and ignore the rest. The fixtures under `libvirt/inventory/fixtures` are hand-written (see the README there). `libvirt/testing/inventory-contract.ts` is the read contract of `LibvirtInventoryPort`: it takes a factory for a binding plus the data it was seeded with (`inventory-seed.ts`), and runs against the real adapter on two daemon containers (`integration/inventory.integration.ts`) and against the in-memory fake.

**Inventory read model and live stream.** `InventoryReadModel` (`virtual-machines/inventory`) keeps each host's machines, networks and pools in memory: a full build on `resynced`, a debounced (250 ms) re-read of each changed object, removal on `undefined`, volumes read on first request and refreshed on pool events. Every read carries, for each host, `available` (false until the first build), `stale` (the host is down or being rebuilt) and `refreshedAt`. A caller scope comes from the BFF in the `x-rebroid-vm-user` header and, for administrators, `x-rebroid-vm-scope: all` (otherwise `owner`): `owner` sees only the machines `MACHINE_OWNERSHIP` says it owns, a machine outside the scope answers `404`, and networks, pools and volumes answer `403 scope_forbidden` to anything but `all`. The read routes and the stream token (`POST /virtual-machines/events/token`) are behind `RequiresFeature('feature.virtual-machines')`; the WebSocket (`/api/v1/virtual-machines/events/ws?token=`) copies the automation run stream: a single-use token, a 60 s authorization after which the stream ends (the browser asks for a new token), and an end when the feature is turned off. Tests of the domain use `InMemoryLibvirt` (`libvirt/testing/in-memory-libvirt.ts`): one object whose `hostsPort`, `inventoryPort` and `eventsPort` fill the three tokens, with several hosts, scripted outside changes, `drop`/`restore`, injected failures and held calls. The boundary check lets spec files of other modules import `libvirt/testing` and nothing else of the adapter's internals. The same contract suites that run on daemon containers run against it (`in-memory-libvirt.spec.ts`).

**Ownership, tags and notes.** `virtual_machine_metadata` (`virtual-machines/persistence`) holds a row per host and libvirt UUID with the owner user id (nullable), tags (at most 20, 1 to 32 characters each, trimmed and unique), a note (at most 2000 characters) and the orphan clock (`lastSeenAt`, `unseenMs`, `checkedAt`). A machine without a row has no owner, tags or note, and a row that would hold nothing is deleted. There is no foreign key to `libvirt_hosts`, so removing a host keeps its machines' records. `MachineMetadataStore` keeps the table in memory and is what `MACHINE_OWNERSHIP` is bound to (`ownerOf`, `metadataOf`, both synchronous); writes go through its queue, table first. `MachineMetadataService` (`virtual-machines/metadata`) does the policy. `PUT /virtual-machines/hosts/{hostId}/machines/{uuid}/metadata` (body `{tags, note}`, the owner or `all`) and `PUT .../owner` (body `{ownerUserId: string | null}`, `all` only, otherwise `403 scope_forbidden`) are behind the feature flag, need the machine in the snapshot of a connected host (`404`, or `503 host_unavailable` while the host is down) and call `InventoryReadModel.refreshMachineView`, so streams show the change and a user who lost sight of the machine gets a removal. Summaries and details carry `ownerUserId`, `tags` and `note` (`InventoryReadModel.annotationOf`). **Orphan clock:** time counts only while the host's snapshot is live. `unseenMs` grows by the time since the later of the row's last count (`checkedAt`) and the moment the snapshot became live (kept in memory), when the host's snapshot is built, when it stops being live, and on every sweep; a machine seen in a live snapshot resets it, and a machine that disappears gets its last sighting at that moment. So an unreachable, disabled or removed host, or an orchestrator restart, adds nothing, and rows of a removed host are never deleted. The scheduled-task action `clean_orphaned_vm_metadata` (registered from `VirtualMachinesScheduledTaskActions`, behind `feature.virtual-machines`, predefined daily at 03:45) deletes rows whose machine has been missing for `VM_ORPHAN_GRACE_DAYS` (1 to 3650, default 30; `app.virtualMachines.orphanGraceDays`). `POST /virtual-machines/owners/clear` (body `{ownerUserIds}`, for the web service, not behind the flag) removes deleted accounts as owner and keeps their machines' tags and notes. The web app calls it from the viewer-revocation maintenance job, which now remembers which of its accounts were deleted (`deletedUserIds`) and tracks the step `virtual-machines` next to `managed` and `external`, so it retries until the orchestrator answers. A machine's creator becomes its owner: the future create flow calls `MachineMetadataStore.update` with a new record (`newRecord`) for the creator, once the machine is in the snapshot.

**Lifecycle and open-machine claims.** `LibvirtMachineLifecyclePort` (`LIBVIRT_MACHINE_LIFECYCLE`; adapter in `libvirt/lifecycle`) starts, shuts down, forces off, reboots, resets, pauses and resumes a machine and sets autostart, each as one pooled lifecycle call (30 s). Every call passes flag 0, so libvirt chooses: a shutdown uses the guest agent when it is configured and answers and ACPI otherwise. A driver that words a state mismatch as a generic error (the test driver does) is read back and reported as `InvalidState`. `VirtualMachineLifecycleService` (`virtual-machines/lifecycle`) is the domain's one way to change a machine: `perform(context, ref, action)` and `setAutostart(context, ref, enabled)`, where `context` is `{caller, actor, maxOpenMachines?, signal?}` (`userContext(caller, limit)` for a user). An action is admitted work of kind `vm_change` (a restore refuses new ones and waits for those running), runs in a per-machine `KeyedSerialQueue`, goes to libvirt, and answers with the machine read again (`InventoryReadModel.readFresh`, which also patches the snapshot). A shutdown returns once libvirt accepts it. `MachineActionJournal` (`MACHINE_ACTION_JOURNAL`, bound to `MachineActivityRecorder`) hears each action, with its actor, right before the libvirt call and when it ends. The routes are `POST /virtual-machines/hosts/{hostId}/machines/{uuid}/actions/{start|shutdown|force-off|reboot|reset|pause|resume}` and `PUT .../autostart`, behind the feature flag, with the owner-scope `404` of the reads; the limit comes from the same `x-rebroid-max-open-apps` header as device starts. **Claims:** `virtual_machine_claims` holds a row for every machine that is open (anything but shut off, so paused stays open) on a host. The owner's count is the claims of machines they own, joined with the metadata table, so an owner change needs no update and machines nobody owns never count. `MachineClaims` registers that count with the open-machine ledger as `virtual-machines` (it counts 0 while the feature is off). A start, or a resume of a machine found shut off, takes its claim in a ledger transaction against the header's limit (`409 open_machine_quota_exceeded`), and is released again when libvirt refuses it for certain; a timeout or lost connection keeps it until the machine is observed. Everything else only observes: a machine seen open is claimed even over the limit, one seen shut off or gone is released, a full snapshot (the read model's build after `resynced`) reconciles the whole host, and the claims of a removed host are dropped.

**Activity reporting.** `MachineActivityRecorder` (`virtual-machines/activity`) is the lifecycle service's journal and also listens to libvirt's machine events. Every action is queued for the web app's audit log when it ends, with its actor: `{kind: 'user', userId}` (from `x-rebroid-vm-user`), a scheduled task by name (`MachineActor` `{kind: 'scheduled-task', taskName}`, which the scheduled VM power actions pass in the context), or "Outside Rebroid". Failures are recorded with the error kind (never a message); a start refused for the open-machine limit changed nothing and is not recorded. `InFlightActions` keeps each action per machine and lets it explain the events it is known to produce (start: `started` and `resumed`; shutdown and force off: `stopped`; pause: `paused`; resume: `resumed`; reboot, reset and autostart: none) while it runs and for 10 s after it ends, 5 min for a shutdown (it is accepted at once and the guest stops when ready). Each expected event is explained once, so a second change in the window is reported. An unexplained `started`, `stopped`, `paused`, `resumed`, `defined` or `undefined` of a machine becomes an outside change (`start`, `stop`, `pause`, `resume`, `define`, `undefine`); `config` events, networks and storage pools are not reported, and nothing is recorded while `feature.virtual-machines` is off. Changes made outside Rebroid while a host is disconnected are not reported either: the resync after reconnecting reconciles the machine claims but does not diff snapshots. Entries go to `virtual_machine_activity_outbox` (id order, `occurredAt`, JSON payload of an `ActivityReport`). `ActivityOutboxSender` posts them oldest first to `POST /api/internal/virtual-machines/activity` on the web app with the shared secret and deletes a row once the web app answers 200; on any other failure it stops and retries with a delay doubling from 1 s to 5 min, so order is kept and a restart of either side resumes delivery. A 400 means the report can never be accepted and drops that row. Rows older than the audit retention are dropped before each pass; only the web app knows the retention, so each 200 answer carries `auditRetentionDays`, the sender uses the last value it saw (30, the web default, before the first), and the web app also ignores a report already past the retention. Delivery is at least once; the web app skips a `reportId` it has stored. Web side: `audit_events.actor_kind` (`user`, `scheduled_task`, `outside`; web schema 11) and the audit actions `virtual_machine.*`; the label of a scheduled task or outside change is composed in the active language, and the CSV export shows it with an `actor_kind` column.

**Console sessions.** `ConsoleSessionService` (`virtual-machines/console/sessions`) opens a machine's console for a browser in two steps. `POST /virtual-machines/hosts/:hostId/machines/:uuid/console/sessions` (behind `RequiresFeature`) checks the caller's scope, that the machine is running or paused, the console info (`409 console_unavailable_state`, `console_setup_required`, `console_restart_required`, `console_unreachable`) and the limits (`429 console_session_limit`; `VM_CONSOLE_MAX_PER_VM`, `VM_CONSOLE_MAX_PER_USER`, `VM_CONSOLE_MAX_SESSIONS`), and stores a single-use session in memory (`ConsoleSessionStore`) for 60 s, bound to the user, scope, host, UUID and domain id. The edge hands `/console/vm/sessions/:id` to the orchestrator's WebSocket (registered in `main.ts`): `preValidation` claims the session and asks the web app (`GET /api/internal/vm-console/authorize` with the browser's cookie, the service secret and the `vmConsoleAuthorizationHeaders`) who the browser is and what it may do; unknown, expired, used and refused ids all answer the same `403`. `runConsolePipe` then does the machine's RFB handshake (always shared, VNC password from `openVnc`), the browser's, and splices the two through `@rebroid/rfb`'s message filter. `consolePolicyOf` is the one place that says what input passes, from the capabilities the session holds (asked for at mint, granted by web at admission): `control` passes keyboard, pointer, QEMU key events and SetDesktopSize (dropped while `resizeLocked`, which is true while an automation holds the machine, and dropped with the keys and pointer when that lease blocks viewer input), `clipboard` passes ClientCutText and keeps the extended clipboard pseudo-encoding in SetEncodings, so QEMU sends no ServerCutText without it. A recheck that finds a held capability gone closes the console `revoked`. `monitorConsoleSession` closes a console on idle (`VM_CONSOLE_IDLE_MINUTES`, reset by keyboard, pointer and clipboard input only), on its lifetime (`VM_CONSOLE_MAX_HOURS`), when it misses a ping, and when the web recheck every 10 s says the user, account session or a capability changed. Closes carry a code and a reason from `consoleCloseReasons`. The service closes consoles when the machine stops or is undefined, its run changes after a resync (a different domain id), its owner changes (owner scope only), virtual machines are turned off, or Rebroid shuts down, and a recheck of the stored owner (owner scope) also ends a console whose owner changed without an event. `POST /virtual-machines/console/sessions/revoke` (service secret, no caller headers, not behind the feature flag) calls `revokeForUsers`: it closes the accounts' consoles and forgets their unopened sessions and mints in flight. The web viewer-revocation maintenance job runs it as its `vm-console` step with the managed and external steps, and the authorize route refuses an account while that step is pending. `closeForMachine`, `closeForHost` and `closeAll` are the hooks for the host and feature changes. Specs use `openConsoleWorld` (`virtual-machines/testing/console-world.ts`): the real Nest app over `InMemoryLibvirt`, a fake RFB server per machine from `@rebroid/rfb/testing`, a fake web authorize route and `ConsoleViewer`, a WebSocket client that plays the browser's handshake. Only `virtual-machines/`, `libvirt/integration` and the web console player's test socket (`shared/ui/console-player/console-socket.test-support.ts`) may import `@rebroid/rfb`.

**Automation console.** `VM_CONSOLE_AUTOMATION` (`virtual-machines/contracts/vm-console-automation.port.ts`, exported by `VirtualMachinesModule`) is how in-process callers drive a running machine's screen: `acquire(ref, { resolution, viewerInput })` returns a lease with `screenshot`, `keys`, `typeText`, `pointer`, `clipboard()`, `ended` and `release`. `ConsoleAutomationService` (`virtual-machines/console/automation`) keeps one `RfbClient` per machine, opened with `openVnc` for the run's domain id and shared by every lease; it asks the guest for the resolution once (`native` when it takes it, else `scaled` with nearest-neighbour resampling and the same mapping for the pointer; a size change by the guest while leased also reads as `scaled`), puts the previous size back with the last release, and refuses a different resolution with `console_resolution_conflict`. It registers each connection with `ConsoleSessionService.watchRun`, so stop, undefine, a new run, host, feature and shutdown events end it through the same paths as viewer sessions. `ConsoleAutomationState` holds which machines are leased: the viewer pipe reads it (`consolePolicyOf` locks resizes, and with `viewerInput: 'block'` drops keys and pointer), and the VM event stream reports it as a `console: { automation, viewerInput }` event and `GET .../console` as the field `automation: { automation, viewerInput }`. `VM_CONSOLE_MAX_AUTOMATION` limits open connections, `VM_CONSOLE_KEY_PACING_MS` is the pause between key events. `typeText` plans with `planText` and the machine's layout and pastes runs no key produces through the guest clipboard (only while `getConsoleInfo` reports `agent-connected`; otherwise `text_untypable` before anything is sent).

`virtual-machines` registers the `libvirt` health contribution, one entry per host, from the hosts port, because the domain owns the feature and health contributions are domain-registered. Connected is `healthy`, an unreachable host `offline`, an unsupported host, a changed key or a connection still starting `unhealthy`, and a disabled host `disabled`; `details` has the real state and its safe reason. Prometheus metrics: `rebroid_libvirt_host_state`, `rebroid_libvirt_pool_in_flight`, `rebroid_libvirt_pool_queued`, `rebroid_libvirt_call_duration_seconds` and `rebroid_libvirt_call_errors_total`, and for the consoles `rebroid_vm_console_sessions_open` (by host id), `rebroid_vm_console_mints_total` and `rebroid_vm_console_admissions_total` (by outcome), `rebroid_vm_console_closes_total` (by close reason) `rebroid_vm_console_bytes_total` (by direction), `rebroid_vm_console_automation_open` (by host id), `rebroid_vm_console_ssh_sessions_open` (by host id) and `rebroid_vm_console_ssh_channel_opens_total` (by host id and outcome).

**Running against libvirt on a Linux machine.** Add the test-stack override, which bind-mounts the host's libvirt run directory (the directory, so a restarted libvirtd does not break the mount; `TEST_LIBVIRT_DIR` overrides `/var/run/libvirt`) and enables the local host, then turn the feature on in the console. The orchestrator runs as root, so libvirt lets it in without polkit.

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml -f deploy/compose.test-libvirt.yaml up -d --build
```

For `pnpm dev` on Linux, set `LIBVIRT_LOCAL_HOST_ENABLED=true` in `apps/orchestrator/.env` (and `LIBVIRT_SOCKET_DIR` if libvirt keeps its sockets elsewhere). Real guests need KVM, so Rebroid targets Linux only.

**Adapter integration tests.** `pnpm test:libvirt-adapter` runs the `*.integration.ts` suites of the orchestrator against libvirtd in a container (the `test:///default` driver over TCP, no KVM), using the image `packages/libvirt-rpc` builds from its pinned release; it builds the image when it is missing. `CONTAINER_ENGINE` picks docker or podman; `--no-build` requires the image and `--remove-image` removes it afterwards. The suites start and remove their own containers. They reach the daemon through `TcpTestTransport`, which is test-only: no configuration or host record selects it, it lives in `libvirt/testing` (left out of the production build) and TCP libvirt has no authentication. They are not part of `pnpm test`; CI runs them in the `libvirt-adapter-integration` job.

**Console integration tests.** `pnpm test:console-integration` runs the orchestrator's `*.console-integration.ts` suites (a separate jest config, outside `pnpm test` and the adapter run) against libvirtd with the QEMU driver, QEMU with TCG (no KVM), sshd and a tiny x86_64 guest (a Debian kernel and a busybox initramfs), all built from `apps/orchestrator/integration/console`. Two containers run: the daemon, and a runner with the orchestrator workspace that shares the daemon's network and its `/var/run/libvirt` and `/var/lib/libvirt/qemu` volumes, as the deployment mounts them. The suites use the real `LibvirtConsoleService`, host registry and lifecycle service with the console contract suite, a real RFB handshake, VNC authentication, `SetDesktopSize` and the clipboard, and the console over the daemon's own sshd with each `authorized_keys` and `sshd_config` variant (`console-ssh.console-integration.ts`). `--no-build` requires the daemon image, `--capture-fixtures` rewrites `packages/rfb/fixtures/qemu`, and `CONSOLE_HARNESS_DAEMON_IMAGE` and `CONSOLE_HARNESS_RUNNER_IMAGE` replace the image tags. CI runs it in the `console-integration` job.

### Console design

UI work in `apps/web` follows [`apps/web/DESIGN.md`](apps/web/DESIGN.md) for tokens, components and visual rules, and [`apps/web/PRODUCT.md`](apps/web/PRODUCT.md) for who the console serves and the scenes it must work in. Tokens live in `apps/web/src/app/globals.css` and shared primitives in `apps/web/src/components/ui`. Update `DESIGN.md` when you change a token or a shared component's look. Check UI changes in light, dark and OLED themes, with a non-default accent, and on a phone-width viewport.

## Local development

You need Node.js 26 with pnpm through Corepack, which Node.js no longer bundles. The display sidecar's WebRTC bridge needs Go, and running real Android containers needs a native Linux host with a rootful engine and binder support. UI and API work runs on macOS too.

```bash
npm install --global corepack
corepack enable
pnpm install
```

Copy the environment templates without overwriting existing files:

```bash
cp -n apps/web/.env.example apps/web/.env.local
cp -n apps/orchestrator/.env.example apps/orchestrator/.env
cp -n apps/display-sidecar/.env.example apps/display-sidecar/.env
cp -n apps/firewall-agent/.env.example apps/firewall-agent/.env
```

Then edit them:

- In `apps/web/.env.local`, set random values for `NEXTAUTH_SECRET` and `MFA_ENCRYPTION_KEY` (at least 32 characters) and choose an `INITIAL_ADMIN_PASSWORD`.
- Use one random value for `ORCHESTRATOR_SHARED_SECRET` in the web and orchestrator files and for `FIREWALL_AGENT_SHARED_SECRET` in both orchestrator and firewall agent files. Replace every `change-me`.
- Point the orchestrator at your engine with `DOCKER_SOCKET_PATH` or `DOCKER_HOST`. `dev.sh` also checks common socket locations.

Start the services you need, each in its own terminal, or all of them with `pnpm dev`:

```bash
./apps/orchestrator/dev.sh
./apps/display-sidecar/dev.sh
./apps/web/dev.sh
```

| Service         | Local address                      |
| --------------- | ---------------------------------- |
| Web             | `https://127.0.0.1:3000`           |
| Orchestrator    | `http://localhost:4100`            |
| Display sidecar | `http://localhost:8000`            |
| Firewall agent  | `/tmp/rebroid-firewall/agent.sock` |

The firewall agent, OCR and the external broker are optional, as in production. Without `FIREWALL_AGENT_SOCKET` in `apps/orchestrator/.env`, the firewall feature is unavailable. To work on network policy, start the agent on Linux with `./apps/firewall-agent/dev.sh` and uncomment `FIREWALL_AGENT_SOCKET` in `apps/orchestrator/.env`; the dev launcher keeps `FIREWALL_POLICY_BOOTSTRAP=false`. For OCR, see the [OCR sidecar guide](apps/ocr-sidecar/README.md); for streaming, the [display sidecar guide](apps/display-sidecar/README.md).

**LAN testing.** In `apps/web/.env.local`, set `DEV_HOST=0.0.0.0`, add your LAN IP to `NEXT_ALLOWED_DEV_ORIGINS`, and set `DEV_HTTPS_KEY` and `DEV_HTTPS_CERT` to a certificate that covers the LAN IP, `localhost` and `127.0.0.1`.

**External devices.** In `apps/orchestrator/.env`, set `EXTERNAL_ADB_BROKER_URL=http://127.0.0.1:8001`, `WEB_INTERNAL_URL=https://127.0.0.1:3000` and a new `EXTERNAL_ADB_BROKER_SECRET` of at least 32 characters; put the same secret in `apps/web/.env.local`. `pnpm dev` then also starts a local broker; `pnpm dev:external-adb` starts only the broker. Enable **External devices** in the console. Wireless pairing needs Android SDK Platform Tools 37 or later on the host.

**Full stack.** To test the containers, run the test stack alongside your source tree. It builds the images and uses separate volumes and ports (`https://localhost:3001`). To test egress gateways with your own adapter, build it with `docker compose -f deploy/compose.yaml --profile egress-adapter build egress-adapter` first:

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml up -d --build
```

Do not run it on the same host as an active production stack: both manage the same host firewall rules and resource prefix.

### Database changes

Every schema change in either app needs its own new migration, including a change to a table added since the last release. Never edit a committed migration or web migration step, including the initial schemas: development, test and release-candidate databases may already have applied it, and the runner does not apply an edited migration again. Fix a committed migration with a new one that also works on databases that applied either version. `pnpm migrations:check`, part of `pnpm check:static`, fails when an orchestrator migration from the latest release tag was edited or removed, or when the web schema changed since that tag without a new `webSchemaVersion`.

- **Orchestrator:** add a TypeORM migration class to `apps/orchestrator/src/database/migrations/`, named `<timestamp>-<slug>.ts` with a timestamp after the last one, and append it to `orchestratorMigrations` in `index.ts`. Backups record the applied migration names, so a restore can check them.
- **Web:** add a step to the ordered runner in `apps/web/src/server/persistence/migrations/`. The runner tracks the schema version in the database's `user_version`.

Each release commits one database fixture per app, generated with that release's schema and representative rows, under `apps/orchestrator/test/fixtures/releases/<version>/` and `apps/web/test/fixtures/releases/<version>/`. The oldest is v0.7.0. The tests migrate every committed fixture to the current schema, so a change that breaks them would also break upgrading or restoring an older database. When you tag a release, add rows for any new tables to each app's generator, then run both generators at the tagged commit and commit the databases:

```bash
pnpm --filter rebroid-orchestrator fixture:generate <version>
node apps/web/test/fixtures/releases/generate-web-fixture.ts <version>
```

Committed fixtures are never regenerated. `.gitattributes` keeps `*.sqlite` binary.

To start again with empty local state, use `pnpm reset:orchestrator-state` or `pnpm reset:all-state` (dry run first, then add `-- --execute`). See [Stored state](docs/operations.md#stored-state).

## Checks

Run the owning workspace's tests first, then the full gate for shared or cross-app changes:

```bash
pnpm --filter rebroid-web test
pnpm --filter rebroid-orchestrator test
pnpm turbo run test --filter=@rebroid/display-sidecar
pnpm turbo run test --filter=@rebroid/core
pnpm check
```

`pnpm check` runs formatting, lint, type checks, tests, API contract drift, dependency boundaries, package rules, dead code detection and production builds. `pnpm check:static` runs everything except the tests and builds. CI runs the same steps as parallel jobs: the static checks, the web tests, the other workspace tests and the builds, with a `check` job that passes only when all of them do.

`pnpm test:backend-services` runs the OCR tests, Compose wiring checks, the Google Play worker fixture, the egress adapter script and the volume archive helper check (`pnpm test:volume-archive-helper`, which runs the orchestrator's backup and restore helper commands against throwaway volumes); CI runs it as a separate job. It needs the [OCR test dependencies](apps/ocr-sidecar/README.md#development) and a Compose version that supports `volume.subpath` and `!override`. `CONTAINER_ENGINE` selects the engine binary for these and the reset scripts, and `OCR_TEST_PYTHON` the Python interpreter.

The web end-to-end suite runs Playwright against a production server on port 3001. The skeleton contract route it tests is compiled only into builds made with `ENABLE_SKELETON_CONTRACT_ROUTE=1`, so build that way first, and do not reuse the build for a release:

```bash
ENABLE_SKELETON_CONTRACT_ROUTE=1 pnpm --filter rebroid-web build
pnpm --filter rebroid-web exec playwright install chromium   # once
pnpm --filter rebroid-web test:e2e
```

Playwright starts `next start` itself, or reuses a server already listening on port 3001 outside CI.

Changes to ADB or scrcpy startup and cleanup ordering need a [manual ReDroid run](apps/display-sidecar/README.md#protected-scrcpy-lifecycle). Changes to the Google Play builder need `pnpm test:gapps-patcher` and a manual build of each affected Android version. Changes to egress routing need `pnpm test:egress-adapter`, the firewall agent tests and the [egress manual verification](apps/egress-adapter/README.md#manual-verification).

### Google Play builders

The [builder registry](apps/orchestrator/src/container-images/gapps/registry.ts) maps every supported Android version to exactly one builder. Each builder declares its source and an ordered array of labelled operations. The orchestrator sends a description of that array to the web app and saves it when a job is queued. A job executes only the registered code. Jobs created before workflow snapshots retain the original step list in the viewer.

1. Add a builder alongside [MindTheGapps](apps/orchestrator/src/container-images/gapps/mind-the-gapps.ts) or extend an existing builder's versions. Register it and update the supported Android versions in core if necessary. Keep step IDs unique and use lowercase letters and underscores. The runner owns `queued`, `complete`, cancellation and cleanup.
2. Compose [operations](apps/orchestrator/src/container-images/gapps/operations.ts) in the order the source needs. Mark the package acquisition step cacheable. Validate the package and base before patching, and finish with image validation. Use a new builder ID if a queued plan would become incompatible. Change the cache suffix whenever the same source revision could produce different bytes.
3. For a new worker recipe, update the Docker worker contract, allowlist its handler in `apps/gapps-patcher/run.sh`, copy any new source files in both Dockerfiles and bump the worker version in the Dockerfile, orchestrator and tests. Keep downloads inside the unprivileged worker. Never bundle APKs or patched images.
4. For Android-Generic updates, review the upstream revision, APK package names, SDK levels and native ABIs with `aapt2 dump badging`. Verify signing certificates with `apksigner verify --print-certs` against the previous trusted set. Review permission XML and init files. Update the [file hashes](apps/gapps-patcher/android16.py), then verify the assembled ZIP and record its SHA-256 and component versions in [the builder](apps/orchestrator/src/container-images/gapps/android-generic.ts).
5. Run the checks and manual builds above. On a fresh profile verify Play Store updates, Google sign-in, a Maps view, and persistence after a restart. Confirm cache hits show the correct step. A successful image build alone cannot verify Google account access.

### API contracts

`packages/orchestrator-contracts` and `packages/display-sidecar-contracts` are generated from each service's OpenAPI document. After changing an API, run the service with `ENABLE_API_DOCS=true` and regenerate:

```bash
pnpm openapi:generate --contract=orchestrator --fetch
pnpm openapi:generate --contract=display-sidecar --fetch
```

Commit the updated `openapi.json` and `src/schema.ts`. `pnpm openapi:check` verifies them offline.

### Dependencies

Manage dependencies from the root workspace with the shared catalog in `pnpm-workspace.yaml` and the single lockfile; keep `catalog:` and `workspace:` references. Deferred major upgrades are listed in [`.github/dependabot.yml`](.github/dependabot.yml):

| Area       | Coordination required                                                  |
| ---------- | ---------------------------------------------------------------------- |
| Node types | Keep `@types/node` on 26.x until the runtime and images move together. |
| TypeScript | Upgrade the compiler and all consumers together.                       |
| Web ESLint | Confirm plugin and config compatibility first.                         |
| NestJS     | Align runtime, testing and adapter packages and the root overrides.    |

Dependabot does not track scrcpy. The [scrcpy update workflow](.github/workflows/scrcpy-update.yml) looks for a new stable release every week, or on demand for a given version. It builds the display sidecar with that release, runs [`scrcpy-smoke.mjs`](apps/display-sidecar/scripts/scrcpy-smoke.mjs) against ReDroid 13 and 16, and opens a `deps/scrcpy-v<version>` pull request only if both pass. The pull request lists upstream protocol changes and still needs the [manual ReDroid verification](apps/display-sidecar/README.md#manual-verification) before merging. Opening it requires **Allow GitHub Actions to create and approve pull requests** in the repository's Actions settings. To update by hand, run `node apps/display-sidecar/scripts/scrcpy-release.mjs apply <version> <sha256>`.

## Releases

Versions follow [semantic versioning](https://semver.org/) over the surfaces [Compatibility](docs/compatibility.md) lists as stable: a release that breaks one of them is a new major version. Pre-release tags such as `v1.1.0-rc.1` work too.

When you rename an environment variable, read the old name as a fallback for the rest of the major version, log one startup warning that names the new variable, keep both in `.env.example` comments and [Configuration](docs/configuration.md) until removal, and add an upgrade note. Remove the old name only in the next major version. Treat Compose service and volume names, workflow definition formats and the backup format the same way: [Compatibility](docs/compatibility.md#what-stays-stable) is the list operators rely on.

### Release checklist

1. On `main`, make sure Checks pass, including the release image build and stack test.
2. Rename `## Unreleased` in [CHANGELOG.md](CHANGELOG.md) to `## v<version> - <date>` and add a new empty `## Unreleased` above it. Upgrade notes come first: anything an operator must change, back up or check, renamed or retired variables, and the minimum version to upgrade from. A pre-release without its own section uses Unreleased.
3. Generate and commit the release's [database fixtures](#database-changes).
4. If the release raises the minimum version to upgrade from, update [Updates](docs/deployment.md#updates) and [Compatibility](docs/compatibility.md).
5. Tag the commit and push the tag:

   ```bash
   git tag -a v1.0.0 -m 'Rebroid v1.0.0'
   git push origin refs/tags/v1.0.0
   ```

6. Watch the [publish workflow](.github/workflows/publish-images.yml). Afterwards check that the GitHub Release has the right notes and that the images verify, as [SECURITY.md](SECURITY.md#verifying-release-images) shows.
7. Install the release on a test host from an existing installation of the previous release, and check that it upgrades and keeps its devices, workflows and backups.

### Publish workflow

The publish workflow first fails when `CHANGELOG.md` has no notes for the tag (`scripts/release-metadata.mjs`). It then builds the four `linux/amd64` images (`app`, `display-sidecar`, `ocr-sidecar`, `egress-adapter`) with [Bake](deploy/docker-bake.hcl), each with an SBOM and full build provenance, pushes them to `ghcr.io/maeek/rebroid/`, signs them by digest with keyless cosign, and creates the GitHub Release from the tag's changelog section.

Besides the version tag, a stable release moves the floating tags it is newest in: `1.2` for its minor line, `1` for its major line and `latest` overall. A backport such as v1.1.5 after v1.2.0 moves only `1.1`, and the GitHub Release is not marked latest. Pre-releases move none.

Checks builds the same four images without pushing them on every pull request, push to `main` and release tag, starts the stack from them, and the publish job waits for it. Both use the GitHub Actions layer cache through `REBROID_BUILD_CACHE`: pull requests only read it, other Checks runs save every stage's layers, and the publish job reuses the layers Checks built for the tag. Checks also carries the web build's webpack cache across runs. The Bake matrix is the one image list: `deploy/save-docker-images.sh` builds the same images with local tags through `deploy/image-builds.mjs`, which reads each build from Compose, so it works with Docker or Podman, and `pnpm test:compose` checks it against Compose. After the first publish, make each package public in its GitHub settings. Releases before v0.6.0 published seven images; their packages and tags were deleted with v0.6.0.

## Pull requests and issues

Describe the problem and the resulting behaviour, list the checks you ran, and call out security, deployment, API contract or manual ReDroid implications. Keep changes focused and never commit secrets, local state or private APKs.

Use GitHub issues for reproducible bugs and scoped feature requests. Report vulnerabilities privately through the [security policy](SECURITY.md).
