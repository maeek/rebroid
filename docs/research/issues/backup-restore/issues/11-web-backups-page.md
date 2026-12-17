# Web Backups page: list, create, progress, download, delete, upload

Status: resolved
Type: task
Blocked by: 06, 08

Spec: ../spec.md (Web: "Backups page"; Solution; user stories 1–31). Design: ../design.md ("Web snapshot handoff", "Orchestrator HTTP API" transfer routes, "Audit events", "Web UI").

- Route `/platform/backups` + navigation item + page search entry, admin only. Grid of backup files (date, size, options, Rebroid version, skipped devices) that hugs its rows; active/last jobs with progress, cancel; create dialog (device data, skip user files, profiles all/active, device picker, running devices stop/skip, APKs, external ADB key, passphrase + confirmation, estimate and free space with refusal when it will not fit, sensitive-data warning); delete with confirmation; download link and upload control using the edge transfer routes.
- Server: orchestrator client + schemas for the backup routes, BFF routes/Server Actions with `getCurrentUser()` + `isPlatformAdmin`, create flow (create job, snapshot, upload, audit `backup.created`), audit for cancel/delete, internal route `/api/internal/backups/authorize` (download/upload/setup-upload, audit events), DTOs in `apps/web/src/shared/contracts`.
- Edge: `deploy/edge/nginx.conf.template` locations for `/backups/transfer/` to the orchestrator (no body size limit for upload, request buffering off, long timeouts, Range passthrough). Check how dev mode reaches orchestrator-direct routes (e.g. the terminal) and mirror it if a mechanism exists.
- Follow `apps/web/DESIGN.md`, the user's UI preferences, existing grid/dialog/Notice components. Tests for models, actions and the authorize route; component tests for the dialog validation.

Done when web tests, lint and typecheck pass.

## Answer

`/platform/backups` page (grid, create dialog with estimate, progress, cancel, delete, download, upload), BFF routes, internal authorize route, edge location `/backups/transfer/`, audit events.
