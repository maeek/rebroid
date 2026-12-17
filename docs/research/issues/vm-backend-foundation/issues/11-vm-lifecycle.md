# VM lifecycle

Status: resolved
Type: task
Blocked by: 04, 10

Spec: ../spec.md (libvirt adapter: contracts `LibvirtMachineLifecyclePort`; VM domain: Lifecycle; HTTP API (action routes)).

**Adapter.** Implement `LibvirtMachineLifecyclePort`:
- start (create with flags);
- shutdown (ACPI, or the guest agent when present);
- force off (destroy);
- reboot, reset, pause, resume and autostart.

**Domain:**
- **Restore guard.** Each action is admitted work in `instance-admission` under a new `vm_change` kind.
- **Ordering.** Serialize per machine with the keyed serial queue. Different machines and hosts run in parallel.
- **Open-machine claims.**
  - A table of claims in its own migration, and a VM counter registered with the ledger.
  - A start, or a resume from shut off, claims a slot inside a ledger transaction using the limit the BFF passes in the quota header. Over the limit, it answers 409 `open_machine_quota_exceeded`.
  - Claims are released when the machine is observed shut off or gone, and reconciled on every `resynced`.
  - Outside starts are claimed even over the limit. Unowned machines never count. Paused machines stay open.
- **Result.** Re-read the machine and return its fresh summary. Shutdown returns once libvirt accepts the request.
- **Scope.** A machine outside the caller's scope answers not found.

**Routes:** `POST …/actions/{action}` and `PUT …/autostart`, in OpenAPI.

Extend the contract suite with each action's resulting state and the `InvalidState` cases.

Done when: Seam 1 tests cover success, conflict, not found by scope, connection loss, ordering and parallelism, the restore guard, the shared limit with a device counter, an outside start claimed over the limit, and reconcile on resync. The contract suite passes on the fake and the real daemons. `pnpm check`, `pnpm migrations:check` and `pnpm openapi:check` pass.

## Answer

Added `LibvirtMachineLifecyclePort` (token `LIBVIRT_MACHINE_LIFECYCLE`): start, shutdown (returns on acceptance; libvirt picks the guest agent or ACPI), force off, reboot, reset, pause, resume and autostart, each one pooled lifecycle call with the 30 s deadline, through procedures added to the RPC package's allowlist (create-with-flags, shutdown-flags, destroy-flags, reboot, reset, suspend, resume, set-autostart). A driver's generic "wrong state" error is read back and reported as `InvalidState`. The in-memory fake implements the port, and one lifecycle contract suite (each action's resulting state, `InvalidState` cases, `NotFound`, abort) passes on the fake and on a libvirtd container. In the domain, `VirtualMachineLifecycleService` runs every action as `vm_change` admitted work (a restore refuses new ones and waits for running ones), serialized per machine, and answers with the machine read again; `POST .../actions/{action}` and `PUT .../autostart` are behind the feature flag, scoped (out of scope is 404) and in OpenAPI. `virtual_machine_claims` (own migration) holds one row per open machine; `MachineClaims` registers the VM counter with the ledger (owner from the metadata table, unowned machines never count, paused stays open), takes a claim for a start or a resume from shut off in a ledger transaction against the quota header's limit (409 `open_machine_quota_exceeded`), claims outside starts even over the limit, releases machines seen shut off or gone and reconciles every host on `resynced`. A `MachineActionJournal` seam lets the activity ticket record in-flight actions with their actor. Deviations: flag 0 for shutdown, the claims owner is read by join, a separate feature-guard test for the action routes, and ticket 10's three unused exports were removed so `pnpm check` passes.
