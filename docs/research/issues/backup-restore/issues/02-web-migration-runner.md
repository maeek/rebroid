# Web migration runner and baseline fixture

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Web: "Migration runner"; user stories 66, 67; Testing Decisions: "Web migration runner", "Old-release fixtures"). Design: ../design.md ("Web database").

- Ordered migration runner in `apps/web/src/server/persistence/migrations/` over a minimal driver interface usable with `better-sqlite3` (runtime) and `node:sqlite` (restore CLI). The runner files and `schema.ts` use only relative `.ts` imports (enable `allowImportingTsExtensions` in `apps/web/tsconfig.json` if needed; keep Next, Vitest and ESLint happy).
- `getDatabase()` uses it: fresh empty database → fresh schema; older `user_version` → step forward in one transaction per step; newer → refused with a clear message (replace the "reset:all-state" message for newer versions; keep a message for databases that are neither empty nor versioned).
- Baseline fixture `apps/web/test/fixtures/releases/v0.8.0/web.sqlite` generated from today's schema (version 9) with representative rows: users with MFA, groups, sessions, API tokens, rate limits, MFA setup tokens, maintenance jobs, recent devices, workflow shortcuts, audit events, settings. Commit the generator script next to it. Do not edit `AGENTS.md`/`CONTRIBUTING.md`/`.gitattributes` (ticket 01 does).
- Tests: fresh database; every committed fixture migrates to the current version; a newer version is refused. Extend `database.spec.ts`.
- Do not bump `webSchemaVersion` unless you add a real migration; v1 needs no new web tables.

Done when web tests, lint and typecheck pass.

## Answer

Runner in `apps/web/src/server/persistence/migrations/` (driver interface shared by better-sqlite3 and node:sqlite, one transaction per step, newer versions refused). Fixture `apps/web/test/fixtures/releases/v0.8.0/web.sqlite` with `generate-web-fixture.ts`. `webSchemaVersion` stays 9.
