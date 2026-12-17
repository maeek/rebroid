# 14 Code review fixes (orchestrator)

Status: resolved
Type: task
Blocked by: 01-13

Code review of `git diff --merge-base b4669f6e` (standards + spec axes). Fix each item below in
`apps/orchestrator/**` (plus the egress migration, which is unreleased and may still change), with tests.

1. Egress repository reads `android_devices` by raw table name (`egress-gateways/persistence/egress-gateways.repository.ts`
   `listRoutedDevices` / `countRoutedDevices`, also used by the feature blocker). AGENTS.md "Code placement":
   modules consume each other's contracts. Replace with a routed-devices capability declared by the egress
   module and provided by android-apps (registration in `onModuleInit`, like `registerRouteReapplier`, to avoid
   a module cycle — or a token if no cycle).
2. Refusals ignore pending automation restores: delete of gateway X and disabling the features must also be
   refused while an unapplied `automation_run_egress_restores` row has `previousGatewayId` = X (or any non-null
   previous gateway, for the feature blockers), listing those devices; otherwise a later restore is abandoned and
   the device stays Direct.
3. Feature-disable race: the blocker runs before the settings write outside any lock, so a concurrent
   `setEgressRoute` can save a route between check and write. Serialize: hold one mutex across blocker + flag
   write, and have route assignment's save + flag recheck run under the same mutex (expose it from
   `FeatureFlagsService`, e.g. `runWithStableFlags`).
4. `requiresFirewallPolicy` is imported from `network-policy/utils/` by android-apps services; move it to a
   network-policy contract/exported file.
5. `docker/egress/docker-egress.module.ts` re-provides `DockerSidecarBuildContextService` (owned by
   `DockerSidecarModule`); import/export it properly instead of a second instance. Drop the speculative
   `createTar(dir, label = ...)` default if it becomes unneeded.
6. Gate supervision on `feature.egress-gateways`: while it's off, don't create networks/adapters or re-attach
   containers; resume when it's enabled (no devices can be routed while it's off).
7. `DockerEgressAdapterService.ensureImage(signal)` caches one promise built with the first caller's signal; an
   abort by that caller fails all waiters. Build with no caller signal (or a shared internal one) and let each
   caller race its own signal.
8. `AndroidAppsQueryService.withEgressRoutes` calls `getGateway` per gateway, which counts routed devices each
   time. Add a light port method returning name + state for a set of ids, without counting.
9. `EgressGatewaysService.create` maps any unique violation to "name taken" (route-table-slot clash too), and
   its comment claims `containerName` is unique though the schema doesn't enforce it. Distinguish the
   constraints (retry slot allocation on a slot clash) and make the comment true (add a unique index on
   `egress_gateways.containerName` in the unreleased egress migration if one-container-per-gateway is kept —
   it is, because two adapters in one netns would fight over the same chains; document that in the service).
10. Add a unique index on `automation_run_egress_restores(runId, deviceId)` in the egress migration and make
    `recordIfAbsent` rely on it.
11. Bare `ConflictException('...')` in the egress route switch and the automation command: use `errorBody(...)`
    with an existing or new error code like the rest of the orchestrator (update the error code list/OpenAPI and
    the web catalog if you add one).
12. Duplicates: move the `restoreEgressRoutes(runId)` try/catch shared by `automation-run-execution.service.ts`
    and `automation-runner.service.ts` into `AutomationEgressRoutesService`; one `assertRoutingEnabled` helper;
    one "Choose an existing egress gateway." error; one orchestrator label map for `EgressGatewayState`
    (`network-policy.service.ts` uses 'stopped'/'down', automations use 'container stopped'/'tunnel down' — use
    the latter); reuse the existing SQLite constraint-error helpers if the repo has them.
13. Backup restore: the staged preparer rewrites device `networkName` for the new resource prefix but not
    `egress_gateways.egressNetworkName`; rewrite it the same way (the egress module also re-derives it).
    Bridge names `rbeg<slot>` don't include the prefix: leave as is but document in the docker egress service
    that two Rebroid stacks on one host are unsupported (CONTRIBUTING already forbids it).

Run orchestrator tests, lint, typecheck, `pnpm openapi:check`, `pnpm boundaries`, `pnpm deadcode`, `pnpm format:check`.

## Answer

Commit `1a9899fd` on `worktree-agent-a148232408763dba9` (based on `b47b5e64`).

1. The egress repository no longer reads `android_devices`. The port declares `EgressRoutedDevicesSource`
   (`listRouted`, `countRouted`, `findDevices`); `AndroidAppsEgressRouteService.onModuleInit` registers it
   (`registerRoutedDevices`) next to the route reapplier, backed by new `AndroidApplicationsRepository`
   methods `listEgressRouted`, `countEgressRouted`, `findDeviceNames`. `EgressGatewayDevicesService` (egress
   module) holds the sources; the service and the feature blocker use it.
2. Automations register `EgressPendingRestoresSource` (`registerPendingRestores`, backed by
   `AutomationRunEgressRestoresRepository.listDevicesAwaitingGateway`). Delete of X and disabling the features
   list devices routed now plus devices an unapplied restore routes back (removed devices skipped).
3. `FeatureFlagsService.runWithStableFlags(op)`: `update` (blockers + write) runs in the same serial queue;
   `setEgressRoute` checks the features and saves a new gateway inside it (no save-then-revert any more).
4. `requiresFirewallPolicy` moved to `network-policy/contracts/firewall-policy-requirement.ts`.
5. `DockerSidecarModule` exports `DockerSidecarBuildContextService`; `DockerEgressModule` imports the module.
   `createTar(directory, label)` takes a required label (sidecar passes `'Display sidecar'`).
6. The supervisor subscribes to feature flags: off = no runtimes (stops supervising), on = loads and
   reconciles every gateway; `supervise` is a no-op while off.
7. `ensureImage` builds without a caller signal; each caller races its own signal.
8. New port method `describeGateways(ids)` -> `Map<id, { id, name, state }>`, no counting. Used by the query
   service, route assignment, device create, network policy warnings and automation polling/restores.
9. Unique `containerName` in the migration and entity; insert errors map by column (name, container, slot);
   a slot clash removes the new network and retries allocation (3 attempts). One-container-per-gateway is
   documented on `EgressGatewaysService`.
10. Unique index `automation_run_egress_restores_run_device_idx (runId, deviceId)`; `recordIfAbsent` is an
    `INSERT OR IGNORE`.
11. Egress command and route switch conflicts use `errorBody('conflict', ...)` (the stale-restore one is
    `retryable: true`). No new error code, so no catalog/OpenAPI change (OpenAPI regenerated from a temporary
    orchestrator and verified identical).
12. `restoreRun` never throws (logs, schedules a retry); runner and execution call it directly.
    `egress-gateways/contracts/egress-routing.ts` has `assertEgressRoutingEnabled`, `isEgressRoutingEnabled`,
    `unknownEgressGatewayError(field)`. `egressGatewayStateLabels` is on the port ('container stopped',
    'tunnel down'). No shared SQLite constraint helper exists in the repo, so the egress one stays, now
    returning the violated column.
13. The staged preparer rewrites `egress_gateways.egressNetworkName` with `egressNetworkNameFor(prefix, id)`
    (`docker/contracts/docker-egress-naming.ts`, shared with `DockerEgressNetworksService`). The bridge-name
    comment notes two stacks on one host are unsupported. The supervisor still uses the stored name (not
    re-derived at runtime) to avoid orphaning a network on a same-host prefix change.

Not changed: creating a device with `egressGatewayId` is not wrapped in `runWithStableFlags` (the provision
job persists the record later); a disable racing a create can still slip through.
