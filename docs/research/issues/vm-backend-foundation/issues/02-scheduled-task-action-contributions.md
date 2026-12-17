# Scheduled-task action contributions

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Platform contribution ports: scheduled-task actions).

Replace the fixed list in `ScheduledTaskActionsService` with a registry owned by `scheduled-tasks`.

- **Registration.** Owning modules register: type key, label, description, optional payload normalizer, run function (receives the payload and the task's name), optional feature flag, and optional predefined schedules.
- **Move the existing actions.** Move the ten actions and their predefined tasks into their owners: APK, Docker or Docker maintenance, Android apps runtime logs, automations workflow history, and container images. Keep every stored type string and predefined key. The column is already `varchar`, so no migration.
- **Imports.** `scheduled-tasks` ends up importing no domain module. Add a boundary rule for this.
- **Unregistered types.** A stored task with an unregistered type fails its run with a clear status. It is not deleted.
- **Feature-gated actions.** An action whose flag is off is not listed, and its runs fail as "feature disabled".
- **API.** The actions list response keeps its shape. Regenerate OpenAPI only if the type schema changes from an enum to a string.

Done when: The existing scheduled-task specs pass unchanged. New tests cover registration, an unknown stored type and a feature-gated action. `pnpm check` passes.

## Answer

Scheduled tasks now own an action registry (`SCHEDULED_TASK_ACTIONS` port, `ScheduledTaskActionsModule`). Owners register type key, label, description, optional payload normalizer, run function `(payload, { taskName })`, optional feature flag and optional predefined tasks from a provider constructor. The ten existing actions (eleven types) and ten predefined tasks moved to APK, Android apps (runtime logs), automations (workflow history), container images (two build actions) and Docker maintenance (prune, volume sizes), with all stored strings and keys unchanged and no migration. `scheduled-tasks` imports no domain module; boundary rule `scheduled-tasks-import-no-domain-module` enforces it. An unregistered stored type fails its run ("not available in this version") and the task is kept. A gated action is hidden and refused for new/edited payloads while its flag is off and its runs fail with `feature_disabled`; predefined tasks are still seeded. The action type is now a plain string in the DTOs, so the OpenAPI schema and generated types changed from an enum to a string. Deviation: `scheduled-task-actions.service.spec.ts` was rewritten because it constructed the old service with six domain ports; its assertions moved to the owners. Other existing specs are untouched; `app.module.spec.ts` only gained assertions.
