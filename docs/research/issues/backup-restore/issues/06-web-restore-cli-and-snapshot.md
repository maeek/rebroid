# Web restore CLI, staged preparer and snapshot producer

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (Web: "Snapshot producer", "Staged database preparer"; Testing Decisions: "Web staged preparer"). Design: ../design.md ("Web database", "Web snapshot handoff", "Audit events").

- `apps/web/src/server/persistence/restore/`: a pure preparer over the migration driver interface and `cli.ts` with `supported-version`, `prepare`, `inspect` (node:sqlite, relative `.ts` imports only). Verify `node apps/web/src/server/persistence/restore/cli.ts supported-version` runs with plain Node 26.
- Tests against real staged web databases (fresh and every committed release fixture): epoch bumped, sessions/rate limits/MFA setup tokens/maintenance jobs cleared, tokens kept and counted, `backup.restored` audit event appended, migrations applied. Also run the CLI once as a child process in a test.
- Snapshot producer `apps/web/src/server/backups/web-snapshot.ts`: online snapshot with `better-sqlite3` `backup()` into a temp dir under the web data dir, the device icon files, the MFA key and schema version; an uploader that sends them as multipart to `PUT /api/v1/backups/jobs/:id/web-snapshot` through the orchestrator client (streamed, not buffered whole) and always removes the temp dir. Test the snapshot contents and cleanup.
- Add the web restore CLI files to the app image: `deploy/app/Dockerfile` copies `apps/web/src/server/persistence/{schema.ts,migrations,restore}` to `/opt/rebroid/web-restore/src/server/persistence/` (keep the relative layout; exclude specs).

Done when web tests, lint and typecheck pass.

## Answer

Web restore CLI `apps/web/src/server/persistence/restore/cli.ts` (supported-version, prepare, inspect), staged preparer, snapshot producer `apps/web/src/server/backups/web-snapshot.ts`; copied to `/opt/rebroid/web-restore` in the image.
