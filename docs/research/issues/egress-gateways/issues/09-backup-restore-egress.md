# 09 Backup and restore of egress data

Status: resolved
Type: task
Blocked by: 05

Spec: ../spec.md (fail-closed, portability). Design: ../design-notes.md (Backup and restore).
Stage 3 code: `apps/orchestrator/src/backups/restore/orchestrator-staged-preparer.ts` and its spec.

## What to build

The staged preparer clears `egress_gateways.lastContainerId`, keeps device gateways, clears
`android_devices.networkIp`, and applies unapplied `automation_run_egress_restores` in the staged database.
Check the backup side (what gets archived, preflight/preview text) for anything that should mention routed
devices whose gateway container may not exist on the new host, and the restore docs.

## Acceptance criteria

- [ ] Preparer spec covers devices with a gateway, gateway rows, and pending restore records.
- [ ] Orchestrator tests, lint, typecheck pass.

## Answer

Branch `worktree-agent-a3cec0024bcdcf9e0`, commit `518998cb` (on 539e7257; integration tip unchanged at merge time).

- **Staged preparer** (`apps/orchestrator/src/backups/restore/orchestrator-staged-preparer.ts`), in the same transaction as
  the existing steps:
  - `android_devices.networkIp = NULL` for every device (in `stopDevices`); `egressGatewayId` is kept.
  - `egress_gateways.lastContainerId = NULL`. `gatewayIp`, slot, exit IP and the rest are kept (design notes only
    name `lastContainerId`; the egress module re-creates the network and recomputes the IP at startup).
  - Unapplied `automation_run_egress_restores` are applied after runs are interrupted, newest first
    (`createdAt DESC, rowid DESC`), like the runtime recovery, so a device ends on the route it had before its
    earliest run. Each record is marked `applied = 1` with `appliedAt`. Already-applied records are untouched.
  - Decision: a record whose previous gateway no longer exists leaves the device on its current gateway (fail
    closed, never silently Direct); a record for a deleted device is just marked applied.
  - Summary gains `egressRoutes: [{ id, name, gatewayName, containerName }]` (routed devices after the restores).
- **Preflight report and restore result** gain `warnings.egressRoutes: [{ deviceId, name, gatewayName, containerName }]`
  (`restore-preflight-report.ts`, `restore-coordinator.ts`, `restore-files.ts`, `dto/restore.dto.ts`).
  `readRestoreResult` and `readRestoreStaging` fill `[]` for files written by an older release.
- **OpenAPI**: `RestoreEgressRouteDto` added and `egressRoutes` added to both warnings DTOs, edited in `openapi.json`
  and regenerated `schema.ts` (`pnpm openapi:check` passes). The field is **optional** in the contract so the web app
  compiles unchanged.
- **Docs**: `docs/operations.md` "After a restore" bullet: devices keep their gateway, the container is found by name,
  "Container stopped" with no internet until it runs, set Direct otherwise, interrupted automation route switches go back.
- Backup side: the orchestrator database is copied whole (`VACUUM INTO`), so gateways and restore records are archived
  with no change.

Deviations / follow-ups:
- Web display is **not** done (outside this ticket's area). A web ticket should show
  `warnings.egressRoutes` in `apps/web/src/features/settings/backups/restore-backup-dialog.tsx` (warning lines) and
  `model/restore-presentation.ts` `restoreResultWarnings`, add `egressRoutes` to `restoreWarningsSchema` in
  `apps/web/src/server/orchestrator/backups/schemas.ts` (optional / default `[]`), e.g.
  "Signal stays on egress gateway Netherlands and has no internet until container gluetun-nl runs on this host."
- The docs name the state "Container stopped"; keep it in step with the label ticket 10 picks.
