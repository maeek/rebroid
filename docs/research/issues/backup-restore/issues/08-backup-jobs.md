# Backup jobs, backup files and the orchestrator backup API

Status: resolved
Type: task
Blocked by: 01, 03, 04, 05

Spec: ../spec.md (Backup jobs, Orchestrator HTTP API, What is included, Storage; user stories 1–31). Design: ../design.md ("Paths and configuration", "Android apps capability for backups", "Web snapshot handoff", "Orchestrator HTTP API").

- `ANDROID_APPS_BACKUP` port implemented in android-apps, with a `backup` lifecycle job kind (recovery discards it).
- `apps/orchestrator/src/backups/` module: config section `app.backups` (dir, externalAdbKeysDir, webRestoreCli placeholders as designed), `backup_jobs` entity/repository, job service (one job at a time, refuse while instance admission is closed and admit under `backup`, estimate from `DOCKER_VOLUME_SIZES` + DB + APK sizes, space check via `statfs` on the backups dir, device selection, stop-or-skip running devices, reservations per device during its copy, archive writing with progress in the job row, cancel, cleanup of partial files, start stopped devices again on completion/failure/cancel, interrupted jobs failed on startup), files service (list with manifest summary, delete, uploads into the backups dir with name normalisation), estimate.
- Databases: orchestrator snapshot with `VACUUM INTO` (or the better-sqlite3 backup API) from the live connection, never a file copy; `migrations` names for the manifest; settings file; runtime snapshots; keyring file (from `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`, or the env keyring) and the web MFA key go into the sealed entry; the external ADB key from `app.backups.externalAdbKeysDir` when chosen.
- Controllers: the `/api/v1/backups/...` routes for estimate, jobs, web snapshot upload, cancel, files, delete (restore routes are ticket 09), and the edge transfer routes `GET /backups/transfer/files/:fileName` (Range) and `POST /backups/transfer/upload` with the web authorization callback (mirror the Docker terminal authorization service). `REBROID_VERSION` read from env; add the Dockerfile `ARG/ENV REBROID_VERSION`, the bake arg, `/app/backups` in the image and `BACKUPS_DIR`/`EXTERNAL_ADB_KEYS_DIR` defaults in `apps/orchestrator/docker-entrypoint.sh`.
- Regenerate the orchestrator OpenAPI contract (`packages/orchestrator-contracts`) and extend `openapi-domain-contract.spec.ts`.
- Tests: job service with fakes of the Docker contracts and the backup port (stopped and restarted or skipped; claims released on success, failure and cancel; space check refusal; one job at a time; cancel leaves no file), Range download, upload name normalisation, an end-to-end archive written from a small real SQLite setup and read back.

Done when orchestrator tests, lint, typecheck and `pnpm openapi:check` pass.

## Answer

`backups` module (jobs, files, transfer), `ANDROID_APPS_BACKUP` with a `backup` lifecycle reservation, `APK_BACKUP_SOURCE`, API under `/api/v1/backups`, edge transfer routes with Range and web authorization, `REBROID_VERSION`, entrypoint defaults. Progress is polled (no event subscription).
