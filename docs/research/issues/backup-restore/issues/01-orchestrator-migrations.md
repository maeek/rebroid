# Orchestrator migrations, baseline fixture and backup_jobs table

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Implementation Decisions: "Schema rule", "Schema changes"; Testing Decisions: "Old-release fixtures"; Further Notes). Design: ../design.md ("Orchestrator schema and migrations").

- Export `orchestratorMigrations` and `knownOrchestratorMigrationNames()` from `apps/orchestrator/src/database/migrations/index.ts`; `DatabaseModule` uses the list.
- Before adding any migration, generate the baseline fixture `apps/orchestrator/test/fixtures/releases/v0.8.0/orchestrator.sqlite` from today's schema with representative rows: managed devices (running, stopped, with several persistent profiles incl. two names sharing a volume, an ephemeral profile), an external device with an attachment, lifecycle jobs, an automation with a queued and a running run plus events and step results, a completed run, triggers, uploaded APKs, docker_volume_sizes rows, image runtime metadata. Commit the generator script next to it. Add `*.sqlite binary` to `.gitattributes`.
- Add migration `1800000010000-add-backup-jobs.ts` (table in the design). Keep `docker_volume_sizes` in the initial migration.
- A test migrates every committed fixture under `test/fixtures/releases/*/` to the current schema and checks the rows survive.
- Update `AGENTS.md` (replace the prerelease rule: every schema change in either app now needs a migration; old-release fixtures must keep migrating) and `CONTRIBUTING.md` ("Database changes": migrations for both apps, how to generate a release's fixtures when tagging, the reset scripts stay for local state). Cover the web side too (ticket 02 builds the runner; describe it as `apps/web/src/server/persistence/migrations/`).

Done when the orchestrator tests, lint and typecheck pass and the AppModule integration test still boots on a fresh database.

## Answer

Migration list in `apps/orchestrator/src/database/migrations/index.ts` (`orchestratorMigrations`, `knownOrchestratorMigrationNames()`), baseline fixture `apps/orchestrator/test/fixtures/releases/v0.8.0/` with its generator (`pnpm --filter rebroid-orchestrator fixture:generate`), migration `1800000010000-add-backup-jobs`, fixture migration test, AGENTS.md/CONTRIBUTING.md migration rule, `*.sqlite binary`.
