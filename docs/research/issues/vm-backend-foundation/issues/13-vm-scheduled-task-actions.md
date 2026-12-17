# VM scheduled-task actions

Status: resolved
Type: task
Blocked by: 02, 12

Spec: ../spec.md (VM domain: Scheduled-task actions).

From the VM module, register "Start virtual machine" and "Shut down virtual machine" through the ticket 02 registry, gated by `feature.virtual-machines`.

- **Payload.** A machine ref, validated on save against the snapshot when one is available, otherwise by format.
- **Runs.**
  - Use the domain lifecycle service with the scope `all` and a scheduled-task actor, so they share ordering, the restore guard, claims and activity with HTTP actions.
  - A scheduled start of an owned machine uses the owner's limit.
  - A missing machine, an unreachable host or the feature being off fails the run with a clear status.

Done when: Tests cover save validation, a successful run with its activity entry, a missing machine, an unreachable host and the feature being off. `pnpm check` passes.

## Answer

"Start virtual machine" and "Shut down virtual machine" are registered through the scheduled-task registry (`start_virtual_machine`, `shut_down_virtual_machine`), gated by `feature.virtual-machines`. The payload is a machine ref `{hostId, uuid}`, checked by format and, while the host's snapshot is live, against it; the run checks the stored payload again. Runs call the lifecycle service with scope `all` and a scheduled-task actor, so ordering, the restore guard, claims and activity are shared with HTTP actions. A scheduled start of an owned machine asks the web app for the owner's limit; that lookup moved from android-apps into the open-machine-ledger module behind a port and token (device behaviour and specs unchanged). A missing machine, an unreachable host or a refused action fails the run with a clear message; feature off follows the registry. The web UI shows VM tasks without change.
