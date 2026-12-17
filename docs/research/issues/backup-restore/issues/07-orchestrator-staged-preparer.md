# Orchestrator staged preparer

Status: resolved
Type: task
Blocked by: 01

Spec: ../spec.md ("Orchestrator staged preparer", step 6; user stories 55, 57–60; Testing Decisions: "Orchestrator staged preparer"). Design: ../design.md ("Orchestrator staged preparer", "Orchestrator schema and migrations").

- `apps/orchestrator/src/backups/restore/orchestrator-staged-preparer.ts` as designed: standalone TypeORM DataSource on the staged file, run `orchestratorMigrations`, then fixups: every device stopped, no container ID, lifecycle stage `stopped`, cleared failure except the new `runtime_image_missing` failure for devices whose image is missing (add the code to `ApplicationFailureCode` and make sure existing status/message helpers render it); lifecycle jobs cleared; active automation runs marked interrupted (look at how a restart recovers runs today and mirror its status/event), run IDs and event sequences kept; external devices marked as needing reattachment; resource names rewritten to the current prefix; host-local caches and `backup_jobs` cleared.
- Return `PreparedOrchestratorSummary`.
- Tests against real staged copies of every committed release fixture (`test/fixtures/releases/*/orchestrator.sqlite`), copied to a temp dir.

Done when orchestrator tests, lint and typecheck pass.

## Answer

`prepareStagedOrchestratorDatabase` with device/job/run/external-device fixups, current-prefix names, cleared host caches; new failure code `runtime_image_missing`. Interrupted runs become failed with a `run.failed` event (restart recovery path).
