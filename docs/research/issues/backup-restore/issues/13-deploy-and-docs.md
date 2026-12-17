# Compose wiring and operator docs

Status: resolved
Type: task
Blocked by: 08, 10

Spec: ../spec.md (Storage; Further Notes). Design: ../design.md ("Paths and configuration").

- `deploy/compose.yaml`: `backups` volume at `/app/backups` and `external-adb-keys` mounted at `/app/external-adb-keys` in `rebroid`; `deploy/compose.test.yaml` test volumes; `scripts/check-compose-wiring.mjs` checks them (`pnpm test:compose`, needs a Compose binary: try `podman compose` or report).
- Docs: `docs/operations.md` Backups section (console and command-line procedures, manual copy kept as fallback, keep the file private), `docs/deployment.md` Updates (take a backup first), `docs/configuration.md` (`BACKUPS_DIR`, `EXTERNAL_ADB_KEYS_DIR`, `BACKUP_HELPER_IMAGE`), `.env.example` comments if the pattern exists. Short, operator-facing, no implementation details.

Done when `pnpm format:check` passes for touched files and the compose check runs or its absence is reported.

## Answer

`backups` volume and `external-adb-keys` mount on `rebroid` (main and test stacks), compose wiring checks, operations/deployment/configuration docs and README updated.
