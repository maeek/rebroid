# Web restore flow, Restoring screen, result notice and setup-screen restore

Status: resolved
Type: task
Blocked by: 09, 11

Spec: ../spec.md (Web: "Restore confirmation", "Restoring screen", "Restore result", "Setup screen"; user stories 33–47, 64). Design: ../design.md ("Orchestrator HTTP API", "Web UI").

- Restore from a listed or uploaded backup: passphrase → preflight (poll) → report (date/version, devices in the backup, devices only here, running devices to stop, space, warnings) → confirmation re-verifying the session with the administrator's password and a typed confirmation, **Keep current device data** toggle with its space need and the no-rollback warning → audit `backup.restore.requested` written before the request → full Restoring screen that polls web's health endpoint and goes to sign-in.
- Every signed-in console shows a Restoring notice while the orchestrator reports `quiescing`/`restarting` (find the cheapest existing poll, e.g. the shell health poll).
- Backups page shows the last restore result in a Notice until dismissed (success with warnings; rollback with the error).
- Setup screen (`/account/required-password-change` for the initial administrator): **Restore from backup** offered only while web holds only that user and the orchestrator setup eligibility is empty; upload (purpose `setup`), preflight, confirm, Restoring screen.

Done when web tests, lint and typecheck pass.

## Answer

Restore dialog (passphrase, preflight report, password + typed confirmation, keep-current-data toggle), Restoring screen, shell restoring notice (`shell:restore-status` poll), result Notice with dismiss, setup-screen **Restore from backup**.
