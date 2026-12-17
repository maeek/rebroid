# Virtual machines: orchestrator foundation

Status: ready-for-agent

Parent: [Virtual machines through libvirt](../virtual-machines/spec.md), the backend half of phases 2 and 3, apart from the console. The libvirt client comes from [libvirt RPC client package](../libvirt-rpc/spec.md) (done, on `feat/libvirt-rpc`).

Decisions:
- [ADR-0001](../../../adr/0001-virtual-machines-through-libvirt.md): libvirt.
- [ADR-0002](../../../adr/0002-virtual-machines-beside-devices.md): VMs are a domain beside devices.
- [ADR-0003](../../../adr/0003-orchestrator-modules-for-virtual-machines.md): module boundaries and the open-machine ledger.
- [ADR-0004](../../../adr/0004-vm-inventory-read-live-from-libvirt.md): inventory and configuration live in libvirt.
- [ADR-0005](../../../adr/0005-libvirt-hosts.md): hosts, connections and minimum versions.
- [ADR-0006](../../../adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md): stored credentials are sealed with the orchestrator keyring.

Vocabulary: [GLOSSARY.md](../../../../GLOSSARY.md).

## Problem Statement

The owner wants Rebroid to manage **Virtual machines** next to **Devices**, on the machine Rebroid runs on and on other Linux **Hosts** over SSH, through libvirt. Users with VM permissions should manage their own VMs, admins should see all of them, and running VMs should count against the same per-user limit as devices. The protocol client exists, but nothing in the orchestrator uses it yet. The orchestrator also isn't ready for a second domain:

- **The shared platform modules know every domain by name.** Scheduled tasks keep a fixed list of actions and import Docker, APK, container-image, automation and Android code to run them. Health builds a fixed response, and one failure in it blocks device pages. The open-device limit is counted inside `android-apps` from Android tables only. Adding VMs the same way would put libvirt into those hubs, let a libvirt outage block device pages, and make VMs read Android tables or the reverse.
- **Nothing stops VM code and device code from reaching into each other.** The boundary checks know Docker and Android but not VMs. Without rules in place before the first line, the two domains will tangle. That's the implementation hell ADR-0002 is meant to avoid.
- **There's no agreed place for libvirt knowledge:** connections and their limits, reconnects, version checks, XML, error numbers and event semantics. If it spreads into domain code, every libvirt quirk becomes a domain change, and tests need a daemon.

The frontend will be designed separately. This spec covers the backend: the orchestrator, plus the web server's internal endpoints that the orchestrator needs. The aim is a tested, stable API that the frontend can later build on without reshaping it.

## Solution

An orchestrator foundation for VMs, built in this order:

1. **Boundaries.** A `libvirt` adapter module and a `virtual-machines` domain module, registered but empty. Rules in the boundary check:
   - VM and device code don't import each other;
   - only the adapter imports the RPC package;
   - platform modules don't import domains.

   Also: a feature flag, off by default, and deployment config for the local host.
2. **Platform contribution points.**
   - Scheduled tasks and health stop importing domains: each domain registers its actions and optional health checks.
   - The open-device count becomes an open-machine ledger that each domain feeds from inside the admitting transaction.
   - Device behaviour is unchanged.
3. **The libvirt adapter.**
   - A registry of hosts: the local one from deployment config, and remote ones added at runtime over SSH with keys Rebroid generates.
   - For each host, one event connection plus a call pool, and a version check.
   - Inventory reads, with XML translated into typed summaries.
   - Change events and lifecycle calls.
   - libvirt errors mapped to a small set of safe errors.
4. **The VM domain.**
   - An in-memory inventory per host, kept current by events, which says when it is stale.
   - Owners, tags and notes stored by Rebroid. Results are scoped so users see what they own and admins see everything.
   - Lifecycle actions, serialized per VM, with restores and the open-machine limit respected.
   - Outside changes and scheduled actions reported to the activity log.
   - Scheduled-task actions to start and shut down VMs.
   - An internal HTTP API in the generated OpenAPI contract.
   - A live event stream that the browser will reach through the edge, the same way automation runs do.
5. **Developer and test wiring.** A test-stack override that mounts the host's libvirt directory. The containerised libvirt daemon from the RPC package for adapter tests. A verification checklist for a Linux KVM host, run when one is available.

Operators see nothing new until the frontend spec lands, apart from the feature flag and a libvirt section in health when the feature is enabled.

## User Stories

### Operator: hosts and connections

1. As an operator, I want Rebroid to manage the VMs on the machine it runs on through the host's libvirt socket, so that a single-host setup needs only a directory mount.
2. As an operator, I want the local host's connection to survive libvirtd restarts and upgrades without remounting, so that routine host maintenance doesn't break Rebroid.
3. As an admin, I want to add a remote host by address, port and user, so that Rebroid can manage VMs on other Linux machines.
4. As an admin, I want Rebroid to generate an SSH key for each remote host and show me its public key, so that I never paste a private key into a browser.
5. As an admin, I want a remote host's key fingerprint pinned on first connect, and a changed fingerprint to stop the connection until I accept it, so that a spoofed host can't receive my commands.
6. As an admin, I want to rename, disable and remove remote hosts, so that I can retire machines.
7. As an admin, I want removing a host to keep its VMs' owners, tags and notes for the grace period, so that re-adding the host by mistake loses nothing.
8. As an operator, I want the VM feature off until I turn it on, so that upgrading Rebroid doesn't change a deployment without libvirt.
9. As an operator, I want the feature unavailable when no host is configured, so that I can't turn on something that can't work.
10. As an operator, I want System health to show each host's state, so that I can tell an outage from an empty host.
11. As an operator, I want each host's libvirt, QEMU and hostname details, and whether KVM is available, so that I can check it meets requirements.
12. As an operator, I want a host older than libvirt 8.0 or QEMU 6.2 shown as unsupported and not used, so that I'm told why instead of hitting odd failures.
13. As an operator, I want a libvirt outage on any host to leave device pages, the viewer and automations unaffected, so that a VM problem never blocks Android work.
14. As an operator, I want one host's outage to leave the other hosts working, so that a single host failing doesn't take down every VM.
15. As an operator, I want Rebroid to reconnect to a host by itself with backoff, so that I don't restart Rebroid after a libvirtd restart or a network blip.
16. As an operator, I want slow guest calls and lifecycle jobs kept off the connection that delivers events, so that a hung guest never delays state updates.
17. As an operator, I want connection failures logged in full but shown with a safe message, so that SSH output and host paths don't leak into user-visible errors.
18. As an operator, I want metrics for each host's connection state, pool use, call latency and errors, so that I can alert on them and size the pool later.
19. As an operator, I want turning the feature off to close every host connection and refuse new VM calls, so that "off" really disconnects.

### Users: inventory

20. As a user with VM permissions, I want to see the VMs I own on every host, so that I can manage my machines in one place.
21. As an admin, I want to see every VM on every host, including ones nobody owns, so that nothing on a host is hidden from me.
22. As an admin, I want VMs created in virt-manager or virsh to appear with no owner, so that I can decide who gets them.
23. As an admin, I want to assign or transfer a VM's owner, so that I can hand machines to users.
24. As a user, I want each VM identified by host and libvirt UUID, so that renaming a VM outside Rebroid doesn't break references to it.
25. As a user, I want each VM's state and reason, such as "paused: I/O error", so that I know why it isn't running.
26. As a user, I want each VM's vCPUs, memory, firmware, autostart and whether it is persistent, so that I understand it at a glance.
27. As a user, I want each VM's disks: target, bus, type and source (file, block device, pool volume or network), so that I know where its data lives.
28. As a user, I want each VM's network interfaces: MAC, model and what they connect to (libvirt network, bridge or direct), so that I know how to reach it.
29. As a user, I want each VM's graphics devices: type and how they listen, so that the console work knows what's available.
30. As a user, I want to read a VM's XML without secrets such as console passwords, so that I can inspect anything Rebroid doesn't summarize.
31. As an admin, I want each host's networks: forward mode, bridge, IP ranges, DHCP range, state and autostart, so that I can see its virtual networks.
32. As an admin, I want each host's storage pools: type, path, state, autostart, capacity, allocation and free space, so that I can see where disks can go.
33. As an admin, I want each pool's volumes: name, format, capacity and allocation, so that I can find disks and ISOs.
34. As a user, I want the inventory to update within seconds when something changes outside Rebroid, so that I never act on stale state.
35. As a user, I want a page to receive VM changes as they happen through a live stream, the way automation runs do, so that I don't have to refresh.
36. As a user, I want reads during a host outage to return the last known inventory for that host, marked stale with its age, so that I still see what was there.
37. As a user, I want reads before a host's first connection to say its inventory isn't available yet, so that an empty list never pretends there are no VMs.
38. As a user, I want a VM whose XML fails to parse to appear with its name, UUID, state and a warning, so that one odd VM doesn't hide the rest.
39. As a user, I want to add tags and a note to my VMs, so that I can organize them without editing their XML.
40. As a user, I want my VM's owner, tags and note to survive a rename, or an undefine and redefine with the same UUID, so that outside changes don't lose them.

### Users: lifecycle

41. As a user, I want to start a stopped VM I own, so that I can use it.
42. As a user, I want a start refused when it would exceed my open-machine limit, counting my running devices too, so that VMs and devices share one fair limit.
43. As a user, I want to shut a VM down gracefully through ACPI, or the guest agent when present, so that the guest OS closes cleanly.
44. As a user, I want to force off a VM that doesn't respond, so that I can recover a hung guest.
45. As a user, I want to reboot, reset, pause and resume a VM, so that I can restart it or free CPU without shutting it down.
46. As a user, I want to turn a VM's autostart on or off, so that it starts or stays down with the host.
47. As a user, I want an action that doesn't fit the VM's state refused with a clear conflict, so that I know nothing happened.
48. As a user, I want two actions on the same VM never to run at once, so that a reboot and a force-off can't race.
49. As a user, I want actions on different VMs and different hosts to run in parallel, so that one slow VM doesn't hold up the others.
50. As a user, I want a graceful shutdown to return once libvirt accepts it, with the final state arriving through the inventory, so that a slow guest doesn't hold my request.
51. As a user, I want an action on a VM I don't own refused as not found, so that VMs I can't see stay invisible.
52. As an operator, I want VM actions blocked while a restore runs, and VM actions already running finished before the restore proceeds, so that a restore never races a VM change.

### Operator: activity and scheduling

53. As an admin, I want every VM action made through Rebroid recorded in the activity log with the user who made it, so that I can audit VM use.
54. As an admin, I want changes made outside Rebroid, such as starts, stops, defines and undefines from virt-manager or virsh, recorded as "Outside Rebroid", so that the log shows the whole story.
55. As an admin, I want actions run by scheduled tasks recorded with the task's name, so that I can tell automation from people.
56. As an admin, I want activity reports to survive a web restart, so that nothing is lost while the web console is down.
57. As a user, I want scheduled tasks that start or shut down a chosen VM, so that machines run only when needed.
58. As a user, I want a scheduled VM task to fail with a clear status when the VM is missing, its host is down or the feature is off, so that I notice broken schedules.
59. As an operator, I want existing scheduled tasks (pruning, APK cleanup, log and history retention, image builds, volume sizes) and device limits to work exactly as before, so that the refactor is invisible.

### Developer

60. As a Rebroid developer, I want the boundary check to fail when VM code imports device code or the reverse, or when anything other than the adapter imports the RPC package, so that the domain split holds without review.
61. As a Rebroid developer, I want the libvirt contracts to speak of hosts, machines, networks, pools and volumes with plain typed fields, so that domain code never handles XML or libvirt error numbers.
62. As a Rebroid developer, I want an in-memory fake of the libvirt contracts with several hosts, so that I can test domain logic and the HTTP API without a daemon.
63. As a Rebroid developer, I want one contract test suite run against both the fake and the real adapter, so that the fake can't drift from libvirt.
64. As a Rebroid developer, I want the adapter tested against a containerised libvirt daemon on libvirt's test driver, so that CI covers real protocol behaviour without KVM.
65. As a Rebroid developer, I want XML parsing tested on real XML from virt-manager, virsh and Windows templates, so that the summaries hold up on real VMs.
66. As a Rebroid developer, I want a new platform action, health check or open-machine counter to need no change in the platform module, so that adding a domain never edits a hub.
67. As a Rebroid developer, I want a test-stack override that mounts my Linux machine's libvirt directory, so that I can run the orchestrator against libvirt locally.
68. As a Rebroid developer, I want the VM API in the generated OpenAPI contract, so that the frontend gets typed DTOs and drift fails `pnpm openapi:check`.
69. As a Rebroid developer, I want the feature flag to gate every VM entry point in one place, so that "off" means off for HTTP, streams, scheduled tasks and connections.
70. As a Rebroid developer, I want CONTRIBUTING to explain the modules, contracts, ledger and boundary rules, so that the next contributor puts code in the right place.

## Implementation Decisions

### Modules and boundaries (ADR-0003)

- **Two new orchestrator modules.**
  - `libvirt` is the adapter: the host registry, connections and pools, RPC calls, XML parsing, event translation and error mapping. Its public surface is its contracts folder and its Nest module, like the Docker module.
  - `virtual-machines` is the domain: the inventory read model, ownership and metadata, lifecycle policy, activity reporting, platform contributions, controllers and the event stream. It has folders per subdomain: hosts, machines, networks and storage, with snapshots and console added by later specs. A `contracts` folder holds what other modules may use later, such as the phase 4 automation target.
- **Boundary rules, added with the empty modules:**
  - only `libvirt` imports the RPC package;
  - outside `libvirt`, code imports only its contracts and its Nest module (the Docker rule, with its type-only exception);
  - no imports in either direction between {`virtual-machines`, `libvirt`} and the device modules (Android apps, Docker, device runtime, Docker maintenance, container images, egress gateways, network policy, APK, display sidecar ADB);
  - `scheduled-tasks` imports no domain module once ticket 02 lands;
  - both new modules join the cross-module persistence rule's domain list.
- **The package boundary check gets stricter.** Its consumer-count exemption for the RPC package is replaced by "exactly one consumer, the orchestrator" once the adapter imports the package. The app image copies the package in its build.
- **No backend-neutral layer.** Device code keeps the Docker and device-runtime contracts. The only shared pieces are the two contribution ports and the ledger.

### Platform contribution ports and the ledger

- **Scheduled-task actions.**
  - The scheduled-tasks module owns a registry. Owning modules register action definitions at startup: type key, label, description, optional payload normalizer, run function, optional feature flag and optional predefined schedules.
  - The existing ten actions and their predefined tasks move into their owners. Stored type strings and predefined keys stay the same. The action type is already a plain `varchar` column, so no migration is needed.
  - A stored task with an unregistered type fails its run with a clear status and isn't deleted.
  - A feature-gated action is hidden while its flag is off, and its runs fail as "feature disabled".
  - A run passes its task's name to the action, which uses it as the activity actor.
- **Health.**
  - Diagnostics gains a contribution port for optional backend checks. Each check has a key, a probe with a deadline, freshness rules like the existing summary probes, and a feature flag.
  - Contributed results appear in the services map under their key, only while the flag is on. They never change the top-level `ok` or the existing per-service booleans that gate device pages.
  - The five existing probes stay where they are.
  - The VM contribution reports each host.
- **Open-machine ledger.**
  - A new platform module. Domains register counters, each a function that counts one owner's open machines using the caller's transaction manager.
  - Callers in a reservation transaction ask the ledger to assert a free slot for an owner against a limit. The ledger sums every counter inside that transaction.
  - `android-apps` registers its existing count (running and provisioning Managed devices plus stopping ones, plus attached External devices) and calls the ledger where it calls its own check today. The error code `open_app_quota_exceeded` and its message stay the same for devices.
  - VMs register a counter over a table of their open-machine claims (below).
  - The limit still comes from the web app through the existing quota header and the internal owner-limit endpoint.

### Configuration, feature flag and hosts (ADR-0005)

- **Local host.**
  - The operator bind-mounts the host's libvirt socket directory into the `rebroid` container and sets a deployment switch that enables the local host.
  - The adapter connects to the remote-protocol socket in that directory, which serves both monolithic and modular daemons.
  - The local host is a host record created and kept in step with that config. It can't be edited at runtime.
- **Remote hosts** (ADR-0006).
  - **Records** hold display name, address, port, user, enabled flag and pinned host-key fingerprint.
  - **Keys.**
    - Rebroid generates an Ed25519 key pair for each host.
    - The private key is sealed with the orchestrator keyring, AES-256-GCM, under the context `['libvirt-host', <hostId>, 'ssh-private-key']`, so a sealed value copied to another row fails to open.
    - It's decrypted for each connection attempt and passed in memory. It's never shown again, logged, returned or written to disk.
  - **`authorized_keys` line.** The public-key response returns the OpenSSH public key and a suggested line: `restrict`, an optional `from=` address list and `command="virt-ssh-helper qemu:///system"`. Rebroid doesn't try to detect the address, because the address the remote host sees can differ behind NAT.
  - **Re-keying** generates a new pair and returns the new public key. The old key stays in use until a connect with the new one succeeds. This is the recovery path after a lost keyring and the rotation path for host keys.
  - **Missing keyring.** A host whose key can't be decrypted is `unreachable` with the reason `key_unavailable`. Create and re-key answer 503, and the rest of the app stays healthy. The keyring provisioning guard counts sealed host keys, so a missing keyring file is never replaced while host keys exist.
  - **Host-key pinning.** The first connect pins the fingerprint. A later mismatch puts the host in `host-key-changed` until an admin accepts the new fingerprint.
  - **Transport.** Connections use the package's in-process SSH transport (`ssh2`): no system `ssh` and no key files on disk. The pinned host key is checked before authentication, and a connect timeout applies. The transport's typed errors map as follows:
    - wrong host key → `host-key-changed`;
    - failed authentication → `Denied`;
    - timeout → `Timeout`;
    - remote exit → `ConnectionLost`.
  - **Storage and access.** Hosts live in a new table. The orchestrator API doesn't check who is calling (the BFF does), and its host routes are meant for admins.
- **TLS** connections aren't offered.
- **Feature flag `feature.virtual-machines`.**
  - Owned by `virtual-machines`, runtime-controlled, off by default, disable policy `block_new`.
  - It's supported when the local host is enabled or a remote host exists.
  - Turning it off refuses new VM calls, closes host connections, hides VM scheduled actions and health, and ends event streams.
- **Minimum versions.** libvirt 8.0 and QEMU 6.2, read when connecting. A host below them goes to `unsupported` and isn't used.
- **Deadlines.**

  | Operation | Deadline |
  |---|---|
  | Connect attempt | 10 s, enforced by the adapter |
  | Read call | 10 s |
  | Lifecycle call | 30 s |

### libvirt adapter

- **Connections per host.**
  - One event connection, which registers subscriptions and also serves quick reads during a full resync.
  - A call pool, 3 connections by default (configurable per host, at most 4). Calls go to the least busy connection.
  - Short-lived dedicated connections for bulk streams and the serial console, used by later specs.
  - libvirtd allows 5 concurrent calls per client by default. The adapter caps in-flight calls on each connection at 4 and queues the rest, with the deadline including queue time.
- **Host states:** `disabled`, `connecting`, `connected`, `unreachable`, `unsupported`, `host-key-changed`. Each has `since` and a safe reason.
- **Reconnects** back off exponentially from 1 s to 30 s with jitter, separately for each host. A dropped event connection resubscribes and then signals `resynced`.
- **On connect:** read host info (hostname, libvirt and QEMU versions, KVM availability from capabilities), check the minimum versions, then subscribe to events.
- **Contracts.** These shapes are decisions, not final code:

  ```ts
  type HostId = string; // Rebroid's host record id
  type MachineRef = { hostId: HostId; uuid: string };

  type HostState =
    | { state: 'disabled' }
    | { state: 'connecting' | 'unreachable' | 'unsupported' | 'host-key-changed'; since: Date; reason?: SafeReason }
    | { state: 'connected'; since: Date; info: HostInfo };

  interface LibvirtHostsPort {
    list(): HostSummary[];               // id, name, kind ('local' | 'ssh'), state
    subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;
    // admin operations on remote hosts
    create(input: RemoteHostInput): Promise<HostSummary & { publicKey: string }>;
    update(hostId: HostId, input: Partial<RemoteHostInput>): Promise<HostSummary>;
    acceptHostKey(hostId: HostId, fingerprint: string): Promise<void>;
    remove(hostId: HostId): Promise<void>;
  }

  interface LibvirtInventoryPort {
    listMachines(hostId: HostId, signal?: AbortSignal): Promise<MachineSummary[]>;
    getMachine(ref: MachineRef, signal?: AbortSignal): Promise<MachineDetail>;
    getMachineXml(ref: MachineRef, signal?: AbortSignal): Promise<string>; // never secure XML
    listNetworks(hostId: HostId, signal?: AbortSignal): Promise<NetworkSummary[]>;
    listStoragePools(hostId: HostId, signal?: AbortSignal): Promise<StoragePoolSummary[]>;
    listVolumes(hostId: HostId, poolUuid: string, signal?: AbortSignal): Promise<VolumeSummary[]>;
  }

  type InventoryChange =
    | { hostId: HostId; kind: 'machine' | 'network' | 'storage-pool'; uuid: string; change: 'defined' | 'undefined' | 'started' | 'stopped' | 'paused' | 'resumed' | 'config' }
    | { hostId: HostId; kind: 'resynced' | 'disconnected' };

  interface LibvirtInventoryEventsPort {
    subscribe(listener: (change: InventoryChange) => void): () => void;
  }

  interface LibvirtMachineLifecyclePort {
    start(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    shutdown(ref: MachineRef, signal?: AbortSignal): Promise<void>; // request only
    forceOff(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    reboot(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    reset(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    pause(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    resume(ref: MachineRef, signal?: AbortSignal): Promise<void>;
    setAutostart(ref: MachineRef, enabled: boolean, signal?: AbortSignal): Promise<void>;
  }
  ```

  - Summaries and details hold only the fields in user stories 25–33.
  - Volumes are identified by pool UUID plus volume name.
- **XML reading.**
  - XML is parsed in the adapter with a maintained library chosen in ticket 07. Prefer one that can round-trip a document, for the edits in later phases (ADR-0004).
  - Unknown elements are ignored when reading.
  - A machine whose XML fails to parse is listed with its identity, state and a warning.
  - Machine XML is always fetched without the secure flag.
- **Error mapping.** libvirt errors map to a closed set:
  - `NotFound`
  - `InvalidState`
  - `Unsupported`
  - `ConnectionLost`
  - `Timeout`
  - `Denied` (authentication, polkit, or the SSH key was refused)
  - `HostUnavailable` (the host isn't connected)
  - `Failed`

  Raw libvirt codes and messages, and SSH stderr, go only to the orchestrator log.
- **Events.**
  - Domain events: lifecycle, reboot, device added and removed, metadata change, agent lifecycle.
  - Network events: lifecycle.
  - Storage pool events: lifecycle and refresh.

  Each maps to `InventoryChange`. Events the package can't decode are skipped. A buffer overflow is handled like a reconnect: a full resync, then `resynced`.

### VM domain

- **Inventory read model (ADR-0004).**
  - An in-memory snapshot for each host: machines, networks and pools, plus volumes for a pool once they're requested.
  - A full build on `resynced`. A per-object re-read on each change, debounced per object at about 250 ms. Removal on `undefined`.
  - Every read response carries, for each host, `available`, `stale` and `refreshedAt`.
- **Ownership and metadata.**
  - A new table keyed by host and UUID: owner user id (nullable), tags (a bounded list of short strings), note (bounded text), created, updated and last-seen times. It gets its own migration.
  - The machine's creator becomes its owner. Machines found without a row have no owner.
  - Last-seen is updated from connected snapshots only.
  - Rows unseen for a configurable grace period (default 30 days) are deleted by a VM scheduled-task action with a predefined daily task. The clock doesn't advance while the host is unreachable or removed.
  - A user deleted in the web app is handled like device owners: the web app's existing owner-cleanup path is extended to clear VM ownership.
- **Caller scope.**
  - Every read, action and stream takes a caller scope from the BFF: either an owner user id or `all` (for admins). The BFF decides the scope from the user's permissions.
  - Reads filter to owned machines when an owner is given. Host-level reads (networks, pools, volumes) are only for `all`.
  - An action on a machine outside the scope answers not found.
  - Owner assignment and transfer accept only `all`.
- **Lifecycle.**
  - Each action is admitted work in the restore guard under a new kind, `vm_change`.
  - Actions are serialized per machine with the keyed serial queue. Different machines and hosts run in parallel.
  - A start, or a resume from a fully stopped state, first takes an open-machine claim for the owner. It's taken in a transaction that asks the ledger for a free slot, using the limit the BFF passes in the quota header, as device starts do. It's released when the machine is observed shut off or gone.
  - Paused machines stay open. Machines without an owner never count.
  - Claims are reconciled on every `resynced`, so a machine started or stopped outside Rebroid is claimed or released. Machines started outside Rebroid are claimed even when that puts the owner over the limit, because the limit only refuses Rebroid starts.
  - Each action goes straight to libvirt. The domain checks state first only where it gives a clearer conflict; libvirt's `InvalidState` stays the authority.
  - After a successful call, the machine is re-read and its fresh summary returned. Shutdown returns once libvirt accepts the request.
- **Activity reporting.**
  - Each lifecycle action records an in-flight operation for its machine. A matching libvirt event within a short window counts as Rebroid's own.
  - Unmatched lifecycle, define and undefine events become outside changes. Config-only events aren't reported.
  - Every action and outside change goes into an orchestrator outbox table. The actor is the calling user (passed by the BFF), "Scheduled task: ⟨name⟩", or "Outside Rebroid".
  - A sender delivers the outbox to a new internal web endpoint, behind the shared secret, which writes audit events. It retries with backoff and deletes rows after delivery. Rows older than the audit retention are dropped.
  - The web app adds actor kinds for scheduled tasks and outside changes to its audit model.
- **Scheduled-task actions** contributed by the VM module:
  - "Start virtual machine" and "Shut down virtual machine". The payload is a machine ref, validated on save. Runs use the domain lifecycle service with a scheduled-task actor. A run fails clearly when the machine is missing, the host is down or the feature is off.
  - The metadata orphan cleanup.

  All of them require `feature.virtual-machines`.
- **HTTP API.** Internal orchestrator API, behind the shared secret like the rest, in the OpenAPI contract. Every route uses the existing feature guard.

  | Routes | Purpose |
  |---|---|
  | `GET /virtual-machines/hosts`, plus create, update, accept-host-key, delete and public-key routes for remote hosts | Hosts |
  | `GET /virtual-machines/machines` (all hosts, scoped) | Machine list |
  | `GET /virtual-machines/hosts/{hostId}/machines/{uuid}` and `…/xml` | Machine detail and XML |
  | `GET /virtual-machines/hosts/{hostId}/networks`, `…/storage-pools`, `…/storage-pools/{poolUuid}/volumes` | Host-level reads |
  | `POST …/machines/{uuid}/actions/{start\|shutdown\|force-off\|reboot\|reset\|pause\|resume}` and `PUT …/autostart` | Lifecycle |
  | `PUT …/machines/{uuid}/metadata` (tags, note) | Metadata |
  | `PUT …/machines/{uuid}/owner` (scope `all` only) | Ownership |

  Errors map to responses as follows:

  | Error | Response |
  |---|---|
  | `NotFound` | 404 |
  | `InvalidState` | 409 |
  | Quota exceeded | 409 `open_machine_quota_exceeded` |
  | Restore in progress | 409 `restore_in_progress` (existing) |
  | `Unsupported` | 422 |
  | `ConnectionLost`, `Timeout`, `HostUnavailable` | 503 |
  | `Denied` | 502, with a safe message |
  | `Failed` | 502 |
- **Live event stream.**
  - The orchestrator issues a short-lived stream token for a caller scope. A WebSocket endpoint then streams inventory changes (machine summaries and host states) filtered to that scope.
  - This copies the automation-run event stream: the token is minted through the BFF, and the browser connects through the edge.
  - Revoking the scope (sign-out, or a permission change) ends the stream, the same way automation streams end.

### Web server changes (backend only)

- A new internal endpoint, behind the shared secret, that takes VM activity events. Plus new actor kinds in the audit model.
- Owner cleanup for deleted users extended to VM ownership, through an orchestrator call.
- **Not in this spec:** VM permission ids. They're added to the shared permission list in the frontend spec, together with BFF routes. The orchestrator API here takes a caller scope and doesn't know permissions.

### Schema changes

All new tables, each in its own migration:
- remote hosts;
- VM metadata (owner, tags, note, last seen);
- open-machine claims;
- the activity outbox.

The scheduled-task action type column is already `varchar`. The web app's audit table gains actor kinds through a web migration step if its schema needs one.

## Testing Decisions

- **A good test** checks what a caller sees: HTTP responses, stream messages, scheduled-task outcomes, health entries and activity deliveries for the domain, and contract results and errors for the adapter. Tests don't reach into snapshot internals, queues, pools or parser structures.
- **Seam 1: domain and API.** The Nest application with the real VM module and the real ledger. An in-memory fake is bound to the libvirt contract tokens. The fake holds several hosts with machines, networks and pools, and can emit changes, drop and restore a host, and fail any call with any error. Scenarios:
  - **Inventory:** before the first connect, while connected, stale during an outage, and one host down while another is up.
  - **Events:** patching the snapshot, and debouncing.
  - **Scoping:** owner versus `all`.
  - **Lifecycle:** success, conflict, not found, connection loss, per-machine ordering and cross-machine parallelism.
  - **Restore guard:** VM actions blocked during a restore.
  - **Open-machine limit:**
    - shared with a device counter;
    - outside starts claimed over the limit;
    - claims reconciled on resync.
  - **Activity:** own actions matched, outside changes reported, outbox retries.
  - **Metadata:** merge, grace period, survival across a rename.
  - **Remote hosts:** CRUD and the host-key-changed state.
  - **Feature guard:** on every route and on the stream.
  - **Scheduled VM actions.**

  Prior art: the HTTP-level tests in the orchestrator's application module spec; the hand-written port fakes in the egress-gateway and backup restore specs; the automation run event stream tests.
- **Seam 2: the adapter against a real daemon.** The adapter, through its contracts only, against the containerised libvirtd from the RPC package's integration suite (`test:///default` over TCP, plus a second daemon container to act as a second host). It covers:
  - listing and detail, XML reading and every lifecycle call;
  - error mapping and events;
  - reconnect after a container restart;
  - pool concurrency: more in-flight calls than one connection allows;
  - the version gate, using a fake host-info response.

  SSH is covered by the package's own tests, with one adapter test using a throwaway `sshd` container if that stays simple. It runs as an integration script outside the default `pnpm test`, with a CI job next to the package's.
- **One contract suite, two bindings.** The behaviours the domain relies on (IDs, field presence, error kinds per call and state, event kinds per action, per-host isolation) are written once and run against the fake in unit tests and against the real adapter in the integration script.
- **XML fixtures.** Parser unit tests on stored samples:
  - virt-manager Linux UEFI;
  - virsh BIOS;
  - a Windows 11 template with TPM and Secure Boot;
  - a transient domain;
  - each network and pool type;
  - one malformed document.
- **Platform refactors.** The existing scheduled-task, diagnostics and device quota specs must pass unchanged. New tests cover registration, unknown stored types, feature-gated actions, contributed health staying out of the top-level `ok`, and the ledger summing two counters inside one transaction.
- **Boundaries.** `pnpm boundaries` is the test for the dependency rules. Each new rule is checked once with a deliberate violation on a scratch branch.
- **Linux host checklist (ticket 14),** run once a Linux KVM machine is available:
  - the directory mount and root access without polkit;
  - a real guest started, shut down gracefully and forced off;
  - events;
  - recovery after restarting libvirtd;
  - a second host over SSH;
  - the serial console stream from the RPC package.

## Out of Scope

- All frontend work: pages, BFF routes, browser DTO mapping, VM permission ids and the permission editor. A separate spec follows once this API is stable.
- The console (spike 02).
- Creating and editing VMs, cloud-init, the ISO library.
- Writes to networks, storage and snapshots; hotplug.
- Windows-specific setup and the ReDroid appliance.
- Automation targets for VMs (parent phase 4) and the MCP server.
- Out-of-band disk transfer, VM backups, and firewall or egress control for VM networks.
- TLS hosts, a Rebroid agent on remote hosts, and backends other than libvirt.
- Moving the existing health probes into contributions.
- Operator documentation. The feature has no UI until the frontend spec, so the operator guides gain a VM section then. CONTRIBUTING gains the developer setup now.
- Development on macOS. Rebroid targets Linux only.

## Further Notes

- **The RPC package:** tickets 05 onwards need `feat/libvirt-rpc` merged into `dev`. Tickets 01–04 don't.
- **No Linux KVM machine is available right now.** Everything up to ticket 13 can be built and tested against the containerised daemon. Ticket 14 waits for a Linux KVM machine and is the only verification of real guests, the local socket mount and SSH hosts.
- **Pool size and the in-flight cap are first guesses.** Profiling at about 100 VMs comes later. The metrics from ticket 05 are what that profiling reads.
- **Phase 4 of the parent spec** adds an automation-target contract to the VM module's contracts folder. The boundary rules already allow automations to use it only through that surface.

## Tickets

Graph:
- 01, 02, 03 and 04 can start now.
- 05 needs 01, 03 and the RPC package on `dev`.
- 06, 07 and 08 need 05.
- 09 needs 07 and 08.
- 10 needs 02 and 09.
- 11 needs 04 and 10.
- 12 needs 11.
- 13 needs 02 and 12.
- 14 needs 06 and a Linux KVM machine.

- [01 Module skeletons, feature flag, local host config and boundary rules](issues/01-module-skeletons-and-boundaries.md)
- [02 Scheduled-task action contributions](issues/02-scheduled-task-action-contributions.md)
- [03 Health contributions for optional backends](issues/03-health-contributions.md)
- [04 Open-machine ledger](issues/04-open-machine-ledger.md)
- [05 Host registry, connection pool and the local host](issues/05-hosts-and-connection-pool.md)
- [06 Remote hosts over SSH](issues/06-remote-ssh-hosts.md)
- [07 Inventory reads and XML summaries](issues/07-inventory-reads.md)
- [08 Inventory change events](issues/08-inventory-change-events.md)
- [09 Inventory read model, scoped read API and live stream](issues/09-inventory-read-model-api-and-stream.md)
- [10 Ownership, tags and notes](issues/10-ownership-tags-and-notes.md)
- [11 VM lifecycle](issues/11-vm-lifecycle.md)
- [12 Activity reporting](issues/12-activity-reporting.md)
- [13 VM scheduled-task actions](issues/13-vm-scheduled-task-actions.md)
- [14 Linux host verification](issues/14-linux-host-verification.md)
