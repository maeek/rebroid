# 05 Schema, feature flag and permission

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Schema, Feature flags, Permissions). Design: ../design-notes.md (Identifiers, Schema).
Repo rule: AGENTS.md + CONTRIBUTING.md "Database changes" (new migration, never edit the initial schema,
v0.8.0 fixtures must keep migrating).

## What to build

- Orchestrator migration `1800000011000-add-egress-gateways.ts` appended to `orchestratorMigrations`;
  entities: new `EgressGatewayEntity` (in the new `apps/orchestrator/src/egress-gateways/persistence/`),
  `AndroidApplication.egressGatewayId` + `networkIp`, `AutomationRunEgressRestoreEntity` (automations
  entities). Register entities where the data source collects them. Migration spec covers the v0.8.0 fixture.
- Feature flag `feature.egress-gateways` in the registry (depends on firewall) and a generic way for a
  module to register a disable blocker so turning off `feature.egress-gateways` or `feature.firewall` is
  refused with `409 egress_gateways_in_use` + devices while any device has a gateway (blocker implemented
  here by querying `android_devices.egressGatewayId`). Web feature management shows the new flag
  (check the web feature list/registry and its dependency rendering).
- Permission `applications:use-egress-gateways` in `packages/core/src/access/permissions.ts` and the web
  definitions (`apps/web/src/shared/permissions/permissions.ts`); check whether web stores permission
  defaults that need a web migration step and add one if so.

## Acceptance criteria

- [ ] Migration up/down + fixture migration tests pass; backups' applied-migration list updated if needed.
- [ ] Feature flags spec: dependency on firewall; disable refused with device list for both flags.
- [ ] Permission appears in the web permission UI; web and orchestrator tests, lint, typecheck pass.

Note: migration must come after 1800000010000; fixture-migration tests must iterate every committed `test/fixtures/releases/*/` directory (v0.8.0 will be replaced by v0.7.0). See design-notes "Coordinator constraints".

## Answer

Built on `worktree-agent-ac5b9ce827fec443b` (based on b4669f6e).

- **Migration** `apps/orchestrator/src/database/migrations/1800000011000-add-egress-gateways.ts`
  (`AddEgressGateways1800000011000`, appended to `orchestratorMigrations`): `egress_gateways`,
  `android_devices.egressGatewayId` (FK, no cascade) + `networkIp`, `automation_run_egress_restores` with index
  `automation_run_egress_restores_applied_run_idx (applied, runId)`. Schema exactly as in the design notes. Down
  drops the tables and rebuilds `android_devices` (SQLite cannot drop an FK column). Backups record migration names
  from `knownOrchestratorMigrationNames()`, so nothing else needed updating.
- **Migration spec** covers defaults, unique name/slot, the source-type check, the device FK (unknown gateway and
  deleting an in-use gateway refused), restore-record defaults/index, entity/schema agreement for the two new tables,
  down to the previous schema, and every committed `test/fixtures/releases/*/` fixture (no hard-coded `v0.8.0`).
- **Entities**: `EgressGateway` (`egress-gateways/persistence/egress-gateway.entity.ts`),
  `AutomationRunEgressRestore` (`automations/entities/automation-run-egress-restore.entity.ts`, registered in
  `AutomationsPersistenceModule`), `AndroidApplication.egressGatewayId` / `networkIp` (no Swagger decorators; ticket 07
  adds the `egressRoute` DTO). Class names follow the repo convention (no `Entity` suffix).
- **Egress persistence**: `EgressGatewaysPersistenceModule` exports `EgressGatewaysRepository` with
  `listRoutedDevices(gatewayId?)` -> `{ id, name }[]` (by name; reads `android_devices` by table name so the module
  imports no android-apps entity). Ticket 06 can use it for the delete refusal.
- **Feature flag** `feature.egress-gateways`: owner `network-policy`, depends on `feature.firewall`, default on,
  `block_new`, and `supportConfigKey: 'app.firewallAgent.socketPath'` (same as the firewall, so defaults and reset stay
  consistent when the agent is absent). Stored settings without the new key start it off when the firewall is stored off.
- **Disable blockers**: `FeatureFlagsService.registerDisableBlocker({ features, assertCanDisable })` returns an
  unregister function (contract in `feature-flags/contracts/feature-disable-blocker.ts`). It runs before the settings
  write for every feature being turned off. `EgressGatewaysFeatureBlocker` (in a minimal
  `egress-gateways/egress-gateways.module.ts`, imported by `AppModule`) refuses turning off either flag with
  `409 egress_gateways_in_use`, message "Set these devices to Direct first: …", `details.devices: [{ id, name }]`.
- **Error codes**: added `egress_gateways_in_use` and also `egress_gateway_in_use` (for ticket 06's delete refusal) to
  the orchestrator registry, the OpenAPI contract and the web catalog (both passthrough: admin-only surfaces).
- **Permission** `applications:use-egress-gateways` in core and web definitions (network access, after "Use internet
  egress"). No web migration: administrators get every permission by group membership, other groups default to not granted.
- **Web feature management**: new row "Egress gateways" in Platform after Firewall enforcement, "Its service is not
  installed" when unsupported. Dependencies now render generically: a feature whose dependency is off shows
  "Requires <label>." and its switch is disabled; turning a feature off also turns off its enabled dependents in the
  same atomic request (the orchestrator otherwise refuses with `feature_dependency_conflict`). No management link yet
  (ticket 10 can add one in `featureDestination`).

Deviations / notes:
- Existing database-backed orchestrator specs ran only the initial migration; they now use `orchestratorMigrations`.
- OpenAPI updated by editing the enums in `openapi.json` and regenerating `schema.ts` (no running orchestrator).
- `egress-gateways` added to the dependency-cruiser orchestrator domain list.
- The blocker is checked before the settings write, not inside it; ticket 07 should check the feature flags inside the
  per-app policy gate when assigning a route so a concurrent disable cannot slip through.
