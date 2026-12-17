# VM lifecycle Server Actions

Status: resolved
Type: task
Blocked by: 07

Spec: ../spec.md (Server Actions; VM machine page: Optimistic state).

- **Actions.** `server/orchestrator/virtual-machines/actions/` (`'use server'`) gains `start`, `shutdown`, `forceOff`, `reboot`, `reset`, `pause`, `resume`, `setAutostart`, `updateMachineDetails`, `setUpConsole` and `setKeyboardLayout`, each through `runSafeAction` with its ability check.
- **Quota.** Start and resume from stopped pass the open-machine quota header.
- **Runner hook.** A client hook, `useVirtualMachineActionRunner`, updates the cached summary from the result. It tracks a shutdown in flight until the stream reports the VM stopped or 120 s pass.
- **Confirmation.** Confirm dialogs for force off and reset.

Done when: action specs cover permissions, the flag, scope, the quota header, `open_machine_quota_exceeded`, `restore_in_progress`, and 409 and 503 mapping. A hook test covers the shutdown in flight and its timeout.

## Answer

- Actions are in `server/orchestrator/virtual-machines/actions/machine-actions.ts`, named `<verb>VirtualMachineAction` (start, shutdown, forceOff, reboot, reset, pause, resume, setAutostart, updateDetails, setUpConsole, setKeyboardLayout). Each parses its input, runs `authorizeVirtualMachines` (account, flag, permission) and calls the orchestrator through `runSafeAction`. Start and resume send the open-machine header; the other actions never do. Lifecycle and autostart return `{ host, machine }`, details return the annotation, console setup returns `{ appliesAt }`, the keyboard layout returns `{ keyboardLayout }`.
- `authorizeVirtualMachines` now also returns `maxOpenMachines` (the account's open-app limit). The 409 `open_machine_quota_exceeded`, 409 `restore_in_progress` and 503 mappings come from ticket 07's error copy and `runSafeAction`; the specs cover each.
- Fixed a typecheck error left by merging tickets 05 and 07: the summary response schema now lists `displayName` and `icon`.
- Hook: `features/virtual-machines/use-virtual-machine-action-runner.ts`. It lives in `features/` because `shared/model` may not import server code. It writes results into the cache under `virtualMachineListQueryKey` (`shared/model/virtual-machines/query-keys.ts`), which ticket 08's stream hook must use. `run(target, action)`, `setAutostart`, `updateDetails`, `setUpConsole` and `setKeyboardLayout` return the `ActionResult` and toast a failure. `pending(target)` names the request in flight; `shutdownInFlight(target)` is true after an accepted shutdown until the cache reads shutoff or crashed, or 120 s pass.
- Confirmation: `ConfirmVirtualMachineActionDialog` (force off and reset) in the same folder; copy is under `virtualMachines.confirm` and `virtualMachines.action.failure` in en and pl.
- Dead-code check: knip lists `src/app/**` as entries, but its vitest plugin also treats spec files as entries, so exports used by these specs pass with no config change. Later tickets consume them: 09 (list quick action, menu, bulk Start and Shut down), 11 (page header, details dialog, console tab, autostart) and 14 (raw list lifecycle) call the runner hook and dialog. `adoptMachine`, `assignOwner`, `releaseMachine` and the host actions stay with tickets 13 and 14.
