# Open-machine ledger

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Platform contribution ports and the ledger: Open-machine ledger; ADR-0003).

Create a small platform module, the open-machine ledger.

- **Counters.** Domains register counters: a function `(manager, ownerUserId) => Promise<number>` that runs in the caller's transaction.
- **Slot check.** `assertOpenMachineSlot(manager, ownerUserId, limit, errorShape)` sums every counter inside the given transaction. It throws the caller's conflict error when the limit is reached, and is skipped when `feature.resource-quota` is off or there's no limit.
- **Move the device count.**
  - Move today's count in `assertOpenDeviceSlot` into an `android-apps` counter: Managed devices running, provisioning or stopping, plus attached External devices.
  - Replace each call site with the ledger, keeping the `open_app_quota_exceeded` code and message for devices.
  - The check stays inside the reservation transaction (AGENTS.md runtime invariant).
- **Boundary rule.** The ledger imports no domain module.

Prior art: `open-device-quota.ts`, `owner-open-device-limit.service.ts` and their specs.

Done when: The existing device quota and reservation specs pass unchanged. A new test shows two registered counters summed inside one transaction. `pnpm check` passes.

## Answer

Added `open-machine-ledger` platform module (`OpenMachineLedger`: `register(key, counter)`, `assertOpenMachineSlot(manager, owner, limit, errorShape)`), summing counters sequentially inside the caller's transaction, skipped without a limit or with `feature.resource-quota` off. The device count moved to an `android-apps` counter registered on module init; the three reservation call sites (provision job, beginJob, external attempt) call the ledger inside their transactions with the unchanged `open_app_quota_exceeded` code/message. Added the `open_machine_quota_exceeded` code (orchestrator registry + web passthrough) for ticket 11. Boundary rule `open-machine-ledger-imports-no-domain` in `.dependency-cruiser.cjs`. Deviations: errorShape is a factory `(open, limit) => Error`; four spec files' constructor wiring changed (assertions unchanged); `assertOpenDeviceSlot` remains as a device-only helper for the unchanged quota spec.
- Contracts: openapi.json enum edited by hand (service not run), schema.ts regenerated offline; 3rd commit.
