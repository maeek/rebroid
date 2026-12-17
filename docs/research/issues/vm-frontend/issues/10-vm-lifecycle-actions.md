# VM lifecycle Server Actions

Status: ready-for-agent
Type: task
Blocked by: 07

Spec: ../spec.md (Server Actions; VM machine page: Optimistic state).

- **Actions.** `server/orchestrator/virtual-machines/actions/` (`'use server'`) gains `start`, `shutdown`, `forceOff`, `reboot`, `reset`, `pause`, `resume`, `setAutostart`, `updateMachineDetails`, `setUpConsole` and `setKeyboardLayout`, each through `runSafeAction` with its ability check.
- **Quota.** Start and resume from stopped pass the open-machine quota header.
- **Runner hook.** A client hook, `useVirtualMachineActionRunner`, updates the cached summary from the result. It tracks a shutdown in flight until the stream reports the VM stopped or 120 s pass.
- **Confirmation.** Confirm dialogs for force off and reset.

Done when: action specs cover permissions, the flag, scope, the quota header, `open_machine_quota_exceeded`, `restore_in_progress`, and 409 and 503 mapping. A hook test covers the shutdown in flight and its timeout.
