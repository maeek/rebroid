# Restore stager, offline coordinator, restore role and supervisor

Status: resolved
Type: task
Blocked by: 03, 04, 06, 07, 08

Spec: ../spec.md (Restore: "One offline restore", "Order", "Rollback", "Current device data"; user stories 32, 40, 41, 48–65; Testing Decisions: "Restore coordinator", "Supervisor"). Design: ../design.md ("Restore", "Supervisor").

- `RestoreStager` implementing `RESTORE_STAGER` (steps 1–6): validate zip/manifest/checksums, open secrets, refuse env keys, compatibility (web via the web CLI `supported-version`, orchestrator via `knownOrchestratorMigrationNames()`), extract, run the web CLI `prepare` and the orchestrator staged preparer, write `staging.json`.
- `RestoreCoordinator` (steps 7–11 + rollback) with `restore-files.ts` (marker/result types and IO): move current DBs/settings/keys/icons/runtime snapshots to `pre-restore-<ts>/`, swap staged files in (web files owned by uid/gid 10001 when running as root), volumes per entry (current-prefix names, copy aside unless discarded, empty, import, create when missing, write names back), APKs into the content-hash store, result file, untracked volumes listed, marker removal on success and rollback. Rollback before/after swap as specified.
- `restore-main.ts` CLI (`--file`, `--pending`), the `restore` role in `deploy/app/rebroid-app.sh`, `deploy/app/supervisor.mjs` changes (marker first, `REBROID_SUPERVISOR_PID`, `SIGUSR2` in-place restart) with tests runnable by `node --test` and wired into a root script that CI runs (e.g. add `test:supervisor` to `test:backend-services`).
- Tests with fakes of the Docker contracts as listed in the spec (order of steps, rollback before and after the swap, current-prefix volumes and rewritten rows, copy-aside/replace/no-copy, restore from copies on rollback, untracked volumes untouched, env-key refusal, marker removed after success and rollback).

Done when orchestrator tests, lint and typecheck pass and the supervisor tests pass.

## Answer

`RestoreStager`, `RestoreCoordinator` (steps 7–11, rollback, on-disk journal for interrupted restores), `restore-main.ts` CLI (`--file`, `--pending`, `--force`), `restore` role, supervisor marker/journal check, `REBROID_SUPERVISOR_PID` and in-place SIGUSR2 restart, `pnpm test:supervisor`.
