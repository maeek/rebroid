# Restore preflight, quiescing and scheduling (online)

Status: resolved
Type: task
Blocked by: 05, 08, 10

Spec: ../spec.md (Restore: "Preflight", "Quiescing a running instance", entry points; user stories 33–45, 47; Testing Decisions: "Restore preflight", "Restore admission"). Design: ../design.md ("Restore", "Orchestrator HTTP API", "Supervisor").

- Preflight service: one preflight at a time, background run of `RESTORE_STAGER` into `.restore/preflights/<id>/`, short expiry (e.g. 30 minutes), discarded when a backup or another preflight starts; report = backup date/version/options, devices in the backup, devices only on this instance (their volumes are kept), running devices that will be stopped, space needed/available (backups dir for staging, `volumeFilesystemFreeBytes` for restored volumes and pre-restore copies), warnings (API tokens, missing images, skipped devices, external devices to reattach). The current state is unchanged.
- Restore request: valid passed preflight only; refuse without `REBROID_SUPERVISOR_PID`; close instance admission, drain, stop every running device through `ANDROID_APPS_BACKUP.stopAndWait`; on any stop failure reopen admission, write no marker, report which device blocked; otherwise write `restore-pending.json` and send `SIGUSR2` to the supervisor.
- Routes: preflights, restore, status, result (+ dismiss), setup eligibility. Regenerate OpenAPI.
- Tests: preflight against real backup files written by the archive writer with staged SQLite (report contents, current state unchanged), admission (refused work, drain, failed stop reopens without a marker), expiry and single-use.

Done when orchestrator tests, lint, typecheck and `pnpm openapi:check` pass.

## Answer

Preflight service and report, quiescing (admission close, drain, stopAndWait), marker + SIGUSR2, status/result/dismiss/setup-eligibility routes, eligibility covers devices, external devices and workflows.
