# Instance admission gate for restores

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md ("Quiescing a running instance"; user stories 39, 45; Testing Decisions: "Restore admission"). Design: ../design.md ("Instance admission").

- Global module `apps/orchestrator/src/instance-admission/` providing `INSTANCE_ADMISSION` (`useExisting`), imported by `AppModule`.
- Gate new work with `admit`/`assertOpen`: device create, clone, start, recreate, configuration changes, APK change, profile switch/delete, remove (not Stop); workflow run creation for every trigger (manual, API, schedule, webhook, AI); APK uploads, runtime file uploads, image build context uploads, image builds and pulls. Find the narrowest choke points (e.g. `AndroidAppsLifecycleService`, the automation run creation service).
- `close()` waits for admitted operations, bounded by a timeout; `reopen()`.
- Tests with the real service and fakes: refused with `restore_in_progress` once closed, admitted work drains before `close()` resolves, Stop still works while closed, reopen admits again.

Done when orchestrator tests, lint and typecheck pass.

## Answer

Global `INSTANCE_ADMISSION` gate (`apps/orchestrator/src/instance-admission/`) on device lifecycle (not Stop), workflow runs, webhooks, uploads, image builds and pulls; `restore_in_progress` 409.
