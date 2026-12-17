# Virtual machines through libvirt

Status: needs-triage

Decisions: [ADR-0001](../../../adr/0001-virtual-machines-through-libvirt.md) (libvirt, not raw QEMU), [ADR-0002](../../../adr/0002-virtual-machines-beside-devices.md) (a domain beside devices), [ADR-0003](../../../adr/0003-orchestrator-modules-for-virtual-machines.md) (orchestrator module boundaries), [ADR-0004](../../../adr/0004-vm-inventory-read-live-from-libvirt.md) (inventory and configuration live in libvirt), [ADR-0005](../../../adr/0005-libvirt-hosts.md) (hosts, SSH, connection pools, minimum versions), [ADR-0006](../../../adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md) (stored credentials sealed with the orchestrator keyring). Vocabulary: [GLOSSARY.md](../../../../GLOSSARY.md).

## Problem Statement

Rebroid manages Android only. The owner also wants to manage Linux and Windows VMs, and their networks and storage, with a web UI as good as Rebroid's. Existing options don't fit: Proxmox is a whole operating system, Cockpit's VM pages look dated, and virt-manager is a desktop app.

Separately, **Managed devices** run as privileged ReDroid containers, so a compromised Android has root on the **Host**. The owner trusts their own use but wants Android kept away from the host.

## Goal

- A second **Backend**, libvirt with QEMU/KVM, managing **Virtual machines** with virt-manager-like capabilities: lifecycle, console, create, networks, storage pools and volumes, snapshots, hotplug and raw XML.
- The machine Rebroid runs on and other Linux **Hosts** over SSH, from the start (ADR-0005). Sized for at least a hundred VMs.
- Users with VM permissions manage the VMs they **Own**. Admins see and manage all of them. Running VMs and devices count against one per-owner **Open machine** limit.
- Linux first, Windows as the end goal.
- Android behind a VM boundary through the same backend.
- The Docker device part stays as it is, apart from shared UI changes (navigation, health, settings).

## Non-goals

- A single generic instance model for devices and VMs (ADR-0002).
- Running or bundling libvirtd in Rebroid's Compose stack. Each host provides it.
- macOS or any non-Linux host, for running or developing.
- TLS connections to libvirt. SSH covers remote hosts.
- Clustering, live migration, high availability, GPU passthrough. Revisit after Windows works.
- Further backends (Incus, Proxmox). Keep the libvirt adapter behind a port so they stay possible.

## Phases

Each phase ships on its own, behind the feature's effective state (disabled by default until phase 3).

### 0. Interim hardening (docs only)

Document running the whole Rebroid stack inside a KVM guest with a binder-capable kernel, so privileged ReDroid only owns that VM. Clarify that the "VM-backed engines aren't supported" line means Docker Desktop and similar, not a full Linux VM.

### 1. Spikes (answer before building)

See `issues/`. Throwaway code only.

### 2. Connection and read-only inventory

- **Hosts.** The local host is the mounted libvirt socket directory, enabled in deployment config. Admins add remote hosts over SSH with keys Rebroid generates. Health shows each host's state, versions and KVM, and hosts below libvirt 8.0 or QEMU 6.2 are marked unsupported.
- **Inventory.** Machines, networks, storage pools and volumes for each host are read live from libvirt and kept current by events. No copy is stored (ADR-0004). Rebroid stores only the owner, tags and notes.
- **Owners and permissions.** Users see what they own and admins see everything. VMs made outside Rebroid have no owner until an admin assigns one. The new VM permissions are separate from device permissions.
- **Live updates.** Pages get a live event stream the same way automation runs do.
- Value: VMs made in virt-manager show up in Rebroid.

### 3. Lifecycle and console

- Start, shut down (ACPI), force off, reboot, pause and resume, autostart. Starts count against the shared open-machine limit.
- Activity log entries for user actions, scheduled tasks, and **Outside changes** ("Outside Rebroid").
- Scheduled tasks can start and shut down VMs.
- Console in the browser (method from spike 02). Keyboard, mouse and clipboard where the protocol allows.
- The backend for phases 2 and 3, apart from the console, is specified in [orchestrator foundation](../vm-backend-foundation/spec.md).
- Enable the feature by default from here.

### 4. Automations on VMs

Automations, and later an MCP server, drive VMs as well as devices. The runner, scheduler, conditions, flow, assertions, AI steps and vision are already target-neutral. The Android parts are the command context (`app`, `adb`, `display`, `networkPolicy`), target preparation and the `android.*` screen and input commands. Steps, in order:

1. **VM screen and input:**
   - Screenshots and input go through the console protocol session chosen in spike 02 (VNC or SPICE, and RDP where the guest offers it), at a fixed resolution set for each automation, so coordinates are stable.
   - libvirt's screenshot and send-key calls are the fallback.
   - The guest agent is optional and used only for shell and files.
2. **Target seam as a pure refactor:** an automation target has a kind (device or VM) and capabilities (screen, pointer, keys and text, shell, files, network policy, lifecycle). An Android adapter wraps today's ports. Device behaviour, run identity, reauthorization and release ordering stay unchanged, and existing tests pass without edits.
3. **Kind-aware target reference:** workflows and runs store the target kind next to its id. Existing rows read as devices. Its own migration.
4. **VM adapter and preparation:** start the VM if needed, wait until ready (running, plus the guest agent when a step needs it), hold the target for the run, release it after. Running on a VM needs VM permissions, not device ones.
5. **Generic commands:** `screen.*` and `input.*` work on any target with the capability. `android.*` commands keep working and stay Android-only. The registry and workflow editor offer only commands the chosen target supports. Stored definitions aren't rewritten.

Value: one workflow tool for phones and desktops, and the base for computer use over MCP. Fits ADR-0002: shared concepts are extracted now because both domains need them.

### 5. Create and edit

- Create wizard: name, firmware (BIOS or UEFI), CPU, memory, disk (new volume or existing), install media (ISO from a pool, or a cloud image), network.
- Linux cloud images with cloud-init (user, SSH key, hostname).
- An ISO and image library, in the spirit of the APK library.
- Edit settings that libvirt allows while running or stopped, through its targeted calls where they exist. Otherwise, read the live XML, change only the edited elements and define it back. No settings are copied into Rebroid (ADR-0004). An **Edit XML** tab covers everything else.
- CPU and memory limits from the user's quota are checked when a VM is created or its resources change.
- Delete with a choice of which volumes to keep.

### 6. Networks, storage and snapshots

- Create, edit, start, stop, autostart and delete libvirt networks (NAT, isolated, routed, bridged), with DHCP ranges and static leases.
- Storage pools (directory first) and volumes: create, resize, clone, upload and download. Pools Rebroid creates live under one host directory.
- Bulk disk transfer bypasses the libvirt connection: a mounted directory on the local host, and rsync (or scp) over the host's SSH key on remote hosts. libvirt streams on a dedicated connection are the fallback for pools Rebroid can't reach directly.
- Snapshots: create, revert, delete, as a tree.
- Hotplug: change CD media, add or remove disks and NICs.

### 7. Windows

- UEFI with Secure Boot (OVMF) and TPM 2.0 (swtpm) for Windows 11.
- virtio driver ISO attached at install. An optional unattended install file.
- qemu-guest-agent for clean shutdown, IP addresses and (later) commands.
- Host requirement docs for OVMF and swtpm packages.

### 8. Android behind a VM

- A ReDroid appliance image: minimal Linux, kernel with binder and ashmem built in, ReDroid started at boot, ADB on the VM's network.
- Create it from the VM wizard as a preset, then attach its Android as an **External device** over TCP (already supported). Viewer, automations and APK installs work through the existing device paths.
- Later and separate: a **Managed device** whose **Runtime** is this VM, so profiles, recreate and backups apply. Needs its own ADR.

### 9. Later

- VM backups: XML always, disks only when the operator asks for them, using the out-of-band transfer from phase 6.
- A networking module shared by Docker and VM subnets, bringing per-machine firewall and egress control to VMs on the local host. Remote hosts get no Rebroid network control.
- A Rebroid agent container for remote hosts, if out-of-band transfer, console tunnelling or network control there need more than SSH.
- An MCP server that exposes devices and VMs as computer-use targets, on top of phase 4.
- More backends behind the same port.

### 10. Container workspaces

General-purpose Docker containers that aren't Android (Kasm-style desktops) as a third machine domain ([ADR-0009](../../../adr/0009-container-workspaces.md), proposed). Earlier phases keep it possible: kind registries in the web, a console player with no libvirt dependency, and Docker contracts that don't assume every container is a ReDroid device.

## Shared UI changes (Docker part)

Superseded by the [frontend spec](../vm-frontend/spec.md)'s information architecture ([ADR-0008](../../../adr/0008-machines-one-user-facing-surface.md)): Machines, Registry and Administration grouped by backend. The notes below still apply.


- Navigation: **Virtual machines** next to **Devices**, shown only when the feature is enabled.
- System health and the platform pages list both backends.
- Shared components (state badge, resource bars, console frame) are extracted when VM pages first need them, without changing device behaviour.
- **Backup dialog.** Once a remote host exists, the dialog says that the keyring in a backup also opens remote host keys. It states this as behaviour, not advice. A passphrase stays optional.
- **Remote host page.** Shows the suggested `authorized_keys` line, with an optional `from=` address field.
- **Operator docs.** When the frontend ships, `docs/operations.md` and `docs/configuration.md` rename "Workflow secret keys" to the orchestrator keyring. They explain that it also seals remote host keys, that backups carry it, and that losing it means re-keying each remote host.

## Implementation sketch

Child specs: [libvirt RPC client package](../libvirt-rpc/spec.md) and [orchestrator foundation](../vm-backend-foundation/spec.md), which is the backend of phases 2 and 3, and [console backend](../vm-console-backend/spec.md), which is the VNC console of phase 3 and the shared automation console for phase 4. The frontend gets its own spec once that API is stable.

- Orchestrator: a `virtual-machines` domain module and a `libvirt` adapter module, with boundaries enforced by `pnpm boundaries` (ADR-0003).
- libvirt access: a TypeScript RPC client generated from libvirt's protocol files, in its own package `packages/libvirt-rpc` (spike 01's answer; spec: [libvirt RPC client package](../libvirt-rpc/spec.md)).
- XML: the XML is the source of truth. Edits change only the elements they touch and keep the rest (ADR-0004; spike 03 checks the round trip).
- Web: `features/virtual-machines`, BFF routes, DTOs in `shared/contracts`, VM permission ids in the shared permission list. Console and event-stream traffic goes through the edge, like viewer media and automation run events. Frontend spec to follow.
- Database: new tables only, each change in its own migration.

## Open questions

- Which console path is the baseline, and which protocols come next (spike 02)?
- Pool size and per-connection limits at around a hundred VMs. Profile them once phase 3 runs on a real host.
