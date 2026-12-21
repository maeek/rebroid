# Libvirt beyond virt-manager — opportunities for Rebroid

Research note · 19 December 2026 · QEMU/KVM · Proposed product direction

**Start with a change preview, a hardware compatibility check and a VM health page.** They solve three everyday problems. What will change on the next boot? Can this host run the configuration? Why is the VM slow or paused? Most of the initial data is available through RPCs already in Rebroid. Scheduled, restore-tested backups are the strongest larger project.

## What the comparison covers

The baseline is the graphical [virt-manager application](https://virt-manager.org/), particularly its [hardware picker](https://github.com/virt-manager/virt-manager/blob/main/virtManager/addhardware.py) and [details editor](https://github.com/virt-manager/virt-manager/blob/main/virtManager/details/details.py). The wider suite includes command-line tools. An operator can also express many advanced settings through XML. “Gap” here means I did not find an equivalent dedicated workflow in the reviewed GUI. Distribution versions, hypervisors and builds vary.

The comparison separates three kinds of work.

- **GUI gap** — libvirt exposes a setting or operation that merits a dedicated control.
- **Deeper workflow** — virt-manager covers the basic task. Rebroid could add checks, history or coordination across machines.
- **Rebroid feature** — the application would own the scheduling, authorization, analysis or recovery logic.

The findings are based on source and documentation. No live hardware, migration or recovery tests were performed for this note.

## What the current checkout already has

The [device catalog](../../apps/web/src/features/virtual-machines/machine/devices/device-catalog.ts) and [device kinds](../../apps/web/src/shared/model/virtual-machines/device-kinds.ts) cover the hardware choices in the virt-manager screenshots. The editor offers **33 choices across 31 XML element types**. USB, PCI and mediated devices share the hostdev element. Existing admin tools discover host devices, suggest storage and network sources, and edit device fragments. A draft is saved as one revision-checked persistent definition. A running VM keeps its current configuration until a full stop and start.

The Add Hardware screenshot shows 22 choices. Rebroid adds these **11 presets**.

| Already available as a preset | What could make it useful beyond XML editing |
| --- | --- |
| Audio backend, USB hub, USB redirection filter | Associate sound cards with audio backends, show remaining USB ports and preview ordered allow/deny rules. |
| Shared memory, memory module, memory balloon | Show backing requirements, available slots, NUMA placement and guest-reported balloon statistics. |
| IOMMU, VirtIO crypto | Explain guest model and driver prerequisites. Distinguish the virtual IOMMU from host IOMMU isolation. |
| NVRAM device, persistent crash log, storage lease | Explain platform requirements, crash-log sizing and lock-manager dependencies. The NVRAM device is separate from the UEFI variables file. |

These are starting fragments. A preset passing the [domain XML schema](https://libvirt.org/formatdomain.html) does not establish that a specific host can start it.

The [RPC allowlist](../../packages/libvirt-rpc/scripts/allowlist.txt) includes device attach, update and detach, disk errors and resizing, memory statistics, CPU and emulator affinity, I/O threads, lifecycle actions and host hardware discovery. Several calls still lack app controls. The [definition service](../../apps/orchestrator/src/libvirt/definition/libvirt-machine-definition.service.ts) currently uses persistent redefinition for edits.

## Ranked opportunities

Effort is relative. **S** uses existing reads and local presentation, **M** adds a bounded API or mutation workflow, and **L** requires durable jobs, recovery or cross-host coordination. The estimates assume QEMU/KVM first.

| Rank | User-facing feature | Comparison | First useful release | Effort |
| --- | --- | --- | --- | --- |
| 1 | Running vs. next boot | Deeper workflow | Compare live and stored definitions by device, highlight pending edits, and identify changes that require shutdown. | S |
| 2 | Hardware compatibility | Deeper workflow | Show supported CPU modes, firmware and device models for the selected architecture and machine type. Explain unknown support. | M |
| 3 | Health and troubleshooting | Deeper workflow | Combine pause reason, disk errors, capacity, memory pressure and recent events into one timeline. | S–M |
| 4 | CPU and I/O placement | GUI gap | Show a host CPU map with vCPU, emulator and I/O thread affinity. Highlight overlaps, sibling threads and offline CPUs. | M |
| 5 | Passthrough readiness | Deeper workflow | Display IOMMU group members, current drivers, existing VM assignments and devices that appear in more than one stored definition. | M |
| 6 | Disk and network limits | GUI gap | Add read/write IOPS, throughput, burst limits and per-interface traffic controls. Show effective limits beside observed use. | M |
| 7 | Guest information | Deeper workflow | Display agent state, guest OS, IP provenance, filesystems, mount-to-disk mapping and last successful refresh. | M |
| 8 | Safe live hardware changes | Deeper workflow | Let admins choose live, next boot or both for a supported device. Verify actual state after completion. | M–L |
| 9 | Scheduled backup and verified restore | GUI gap + Rebroid feature | Back up one running VM, retain a manifest, restore into an isolated copy and record the result. Add incrementals after full recovery works. | L |
| 10 | Backing-chain and block-job manager | GUI gap | Draw disk dependencies, flag broken or shared parents, then offer monitored copy, flatten and commit operations. | L |
| 11 | Advanced memory and NUMA | GUI gap | Map guest cells to host nodes, check page availability and configure huge pages, preallocation, memory backing and virtio-mem. | M–L |
| 12 | Network policy and address management | Deeper workflow | Manage DHCP reservations, DNS records, port groups, bandwidth and supported per-NIC network filters. Preview affected machines. | M–L |
| 13 | Migration readiness and host maintenance | Deeper workflow | Check CPU compatibility, storage reachability, network mappings, firmware and pinned devices before moving a VM. Plan a host drain. | L |
| 14 | Configuration history and profiles | Rebroid feature | Save redacted before/after changes, compare machines, detect drift and preview a profile across selected VMs. | M–L |
| 15 | Confidential guests | GUI gap | Report host and guest support for launch security, firmware and device restrictions before offering a guided configuration. | L |

## Implementation notes

### 1. Change preview and compatibility

Use [domain capabilities](https://libvirt.org/formatdomaincaps.html) for the actual emulator, architecture, machine type and virtualization mode. Combine those results with host capabilities and live and inactive domain XML. The current client already exposes the corresponding calls. Cache by host and configuration, and invalidate after reconnect or a host upgrade.

Compare semantic fields. Match disks by target and NICs by MAC. Prefer a stable alias or bus address for other devices. If identity is ambiguous, show an unmatched pair. Preserve meaningful boot order. Ignore runtime-only values such as dynamically allocated display ports where appropriate. Keep passwords, cookies and other secure data out of previews, history and logs.

Show **supported**, **unsupported** and **unknown** separately. If a capability is absent from the reply, explain what could not be verified. Schema validation and capability checks cannot guarantee a successful boot.

**Acceptance example** — Add a second NIC while a VM runs. The preview shows the new NIC under next boot, keeps the live count unchanged and clears the difference after a verified restart.

### 2. Health, guest insight and troubleshooting

Start with domain state and reason, disk errors, block capacity, memory statistics and existing event subscriptions. Add guest information, interface addresses, filesystem mapping and domain warnings through the [domain API](https://libvirt.org/html/libvirt-libvirt-domain.html). Key additions include `virDomainGetGuestInfo`, `virDomainInterfaceAddresses`, `virDomainGetFSInfo` and `virDomainGetMessages`.

- Distinguish guest filesystem free space, virtual disk capacity, allocated host bytes and storage pool headroom.
- Show whether an address came from the guest agent, a DHCP lease or neighbor discovery. Report freshness per source.
- Treat a missing agent or a missing balloon statistic as unavailable. Never display an invented zero.
- Store a bounded history for CPU, memory, disk latency and network throughput. Mark counter resets after a restart or migration.
- Keep logged-in usernames and detailed host paths behind explicit permissions. Use guest-agent calls on demand to avoid slowing ordinary inventory reads.

**Acceptance example** — A paused VM with a disk I/O error shows the affected disk and recent pool-space history. The UI distinguishes a confirmed error from a suspected cause.

### 3. Placement, passthrough and service limits

The [domain XML reference](https://libvirt.org/formatdomain.html) describes CPU sets, emulator and I/O thread pinning, NUMA policy, huge pages, disk throttling and memory devices. The [host API](https://libvirt.org/html/libvirt-libvirt-host.html) exposes CPU comparison, free pages and per-cell memory. Rebroid already has several pinning RPCs. Add the missing topology and capacity reads before recommending placement.

- **CPU map** — Separate sockets, cores, sibling threads and NUMA nodes. Show shared assignments as warnings. CPU affinity alone does not reserve a core.
- **PCI and GPU assignment** — Extend the current host-device projection with selected [node device metadata](https://libvirt.org/formatnode.html), including IOMMU groups and driver bindings. Warn when the host may need a selected controller. Do not automatically detach sibling devices.
- **Storage quality of service** — Start with per-disk limits through `virDomainGetBlockIoTune` and `virDomainSetBlockIoTune`. Validate total versus directional limits and show units explicitly. Add shared throttle groups later.
- **Network controls** — Use [network XML](https://libvirt.org/formatnetwork.html) for DHCP, DNS, port groups and bandwidth. Offer [network filter](https://libvirt.org/formatnwfilter.html) profiles for supported interfaces, explain backend restrictions and preview the policy before applying.
- **Specialized devices** — Consider guided forms for virtio-mem, NVDIMM, virtio-pmem, vDPA, vhost-user and VirtioFS shared-memory prerequisites. Many are variants of existing device types.

### 4. Live changes and long-running operations

A safe first live-edit release could cover removable media or a supported NIC link-state change. Use [device modification flags and events](https://libvirt.org/html/libvirt-libvirt-domain.html) and preserve the existing persistent-only default. Show separate results for runtime and stored configuration. A live detach request can return before the device is actually gone.

Re-read both states after the operation, after timeout and after reconnect. If only one side succeeded, show the difference and offer a deliberate reconciliation action. Never silently restart a VM or retry a mutation whose outcome is unknown.

For storage, begin with a read-only backing-chain graph. Add block copy, pull and commit only after tracking shared parents, job progress, cancellation and reconnection. Make disk expansion explicit about guest-side partition and filesystem changes. Exclude shrink from the first release.

### 5. Backup and restore

Libvirt supports [full and incremental disk backups](https://libvirt.org/formatbackup.html), [checkpoints](https://libvirt.org/formatcheckpoint.html) and [live full backup](https://libvirt.org/kbase/live_full_disk_backup.html). A snapshot provides a recovery point. A checkpoint tracks disk changes. Neither alone proves that an independent backup can be restored.

1. Begin with a full backup to an approved destination. Record disk identity, included and excluded volumes, configuration revision, consistency level and required firmware or TPM state.
2. Use guest quiescing only where supported, with bounded freeze time and a guaranteed thaw attempt. Report crash-consistent and application-consistent results separately.
3. Restore to a new identity on an isolated network. Verify data and boot, and show the last successful restore test beside the backup date.
4. Add checkpoint-based incrementals, dependency-aware retention and off-host copies. Never expire a parent while a retained recovery point needs it.

Rebroid would own scheduling, manifests, access control, retention, integrity checks and restore verification. Start with one tested storage backend. A disk-only backup can omit state necessary to boot or unlock an encrypted guest.

### 6. Migration, maintenance and fleet automation

Virt-manager already provides individual migration. Rebroid could answer which VMs can move, where they can move and why others are blocked. Use [libvirt migration guidance](https://libvirt.org/migration.html) and hypervisor CPU comparison. Check local disk copies, shared storage, CPU modes, host devices, network names and firmware paths. Some migration modes have incompatible transport requirements.

Start with a read-only compatibility matrix. Later add serial evacuation, bandwidth limits, progress, stop-on-failure and post-move verification. Reconcile source and destination before retrying. Update ownership references, quotas, activity records and console routing after confirming the destination.

Other app-level opportunities include scheduled power windows, expiring lab VMs, per-owner budgets, bulk profile previews, backup-age alerts and maintenance notifications. These require Rebroid policy and durable state beyond libvirt.

## Suggested delivery order

| Milestone | Scope | Exit condition |
| --- | --- | --- |
| A · Read-only insights | Change preview, capability checks, disk health and passthrough warnings | A user can explain a pending change or blocked device without reading XML. |
| B · Guided controls | Pinning, disk limits, network limits, guest information and one live operation | An admin can verify the effective configuration and recover from a partial live change. |
| C · Recovery | Full backup, isolated restore, then incremental chains | A recovery test can boot a restored copy without modifying the source. |
| D · Fleet operations | Profiles, drift reports, migration preflight and host maintenance | An operator can preview the affected VMs and resume an interrupted job safely. |

**Keep baseline parity separate.** Inline creation of a disk image, a dedicated boot-order editor, snapshot management, cloning and ordinary migration are useful backlog items. They are familiar virt-manager functions. Track them separately from the opportunities above.

## Engineering constraints

- Check the [driver support matrix](https://libvirt.org/hvsupport.html) and the target host. Gate each control by actual support and permission. A generated RPC method alone is insufficient.
- Extend the protocol allowlist and regenerate from the pinned release. Keep Rebroid policy in the orchestrator and typed HTTP contracts in sync. Some public libvirt APIs require multiple remote procedures.
- Route edits through the existing machine lifecycle and revision checks. Reauthorize queued work, respect restore exclusions and retain an activity record.
- Start with read-only views when a change can interrupt storage, networking, host access or another VM. Require explicit review for disruptive actions.
- Test against disposable KVM guests, including missing guest agents, old daemons, inaccessible storage, disconnects, stale revisions and partial failures. Keep a plain manual path when a discovery call is unavailable.

## Decisions before implementation

1. Which host versions, machine types and storage backends should be in the first tested support matrix?
2. Which guest details and performance controls should owners see or change within administrator-defined limits?
3. Where will backups live, and which guest state must be recoverable for Windows, Linux and TPM-backed machines?
4. Should the first fleet feature prioritize maintenance planning or configuration drift? Both can use the same normalized inventory.
