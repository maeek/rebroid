# 08 Automation step: set egress gateway for the run

Status: resolved
Type: task
Blocked by: 07

Spec: ../spec.md (Automations, stories 47-54). Design: ../design-notes.md (Automation step).

## What to build

- Orchestrator command `container.network.setEgressGateway` (next to the container network commands),
  durable restore records, restore on finish / cancel / interrupted-run recovery, permission and gateway
  existence rechecked during preparation (reauthorization path), AI-driven switches bound to fresh gateway
  state, switches serialized through the per-app policy gate, optional wait for exit IP change.
- Web workflow editor action for the step (mirror `actions/network/set-restrictions.action.tsx` and the
  presentation registry), with a gateway picker fed through the BFF.
- Regenerate the OpenAPI contract if the API changes.

## Acceptance criteria

- [ ] Step executor spec: switch + restore on finish, cancel and recovery; record written before switching.
- [ ] Preparation refuses a revoked permission or deleted gateway.
- [ ] Two runs switching the same device are serialized.
- [ ] Web action renders and validates (vitest); orchestrator and web tests, lint, typecheck pass.


Note (after wave 3): read the `## Answer` of tickets 06, 07, 10. Non-admin users need gateway names and
states for pickers. Both ticket 08 and 11 (running in parallel) need it, so both must use exactly this,
creating it if absent (identical content avoids merge pain):
- `apps/web/src/shared/contracts/egress-gateways.ts`: add `export type EgressGatewayOption = { id: string; name: string; state: EgressGatewayState }`
- `apps/web/src/server/orchestrator/egress-gateways/options-actions.ts` (`'use server'`):
  `listEgressGatewayOptionsAction(): Promise<ActionResult<EgressGatewayOption[]>>` (follow the existing
  ActionResult/safe-action pattern), allowed for platform admins and accounts with
  `applications:use-egress-gateways`, empty list when `feature.egress-gateways` is off; it calls the existing
  orchestrator list and maps to options. `egressGatewayStateSchema` in `server/orchestrator/egress-gateways/schemas.ts`
  is currently an unused export (knip); use it or unexport it.
Orchestrator side: call `AndroidAppsEgressRouteService.setEgressRoute` (ticket 07), which serializes through
the per-app gate; extend the automation port (`ANDROID_APPS_AUTOMATION`) if the automations module must not
import android-apps services directly (AGENTS.md: "Automations use `ANDROID_APPS_AUTOMATION`").

## Answer

Branch `worktree-agent-a632b6ce54fca49f4`, commit `282edfd5` (on 96db20d1; the integration branch had not moved).

**Orchestrator**
- Command `container.network.setEgressGateway` (in `ContainerNetworkAutomationCommandsService`), label "Set egress gateway",
  input `{ gateway: string | null (name or id; null = Direct), waitForExitIpChange?: boolean = false }` (schema refuses
  waiting with Direct), `requiredPermissions: ['automations:manage-network', 'applications:use-egress-gateways']`,
  outputs `gatewayName`, `exitIp`. Managed devices only, and only inside a run (needs `runId`).
- `automations/egress/AutomationEgressRoutesService` (+ `AutomationEgressModule`, imported by the commands and execution
  modules) and `persistence/AutomationRunEgressRestoresRepository` (`recordIfAbsent`, `listUnapplied`, `markApplied`):
  - `setRunRoute`: resolves the gateway fresh (`EGRESS_GATEWAYS.findGateway`, id then name), checks both features, then
    in a per-device in-process queue first applies stale unapplied records of finished runs for that device, then
    calls the new port method `ANDROID_APPS_AUTOMATION.setEgressRoute(id, gatewayId, { beforeChange })`; `beforeChange`
    writes the restore record inside the per-app policy gate before the route is saved (record failure = no switch).
    A busy gate (`application_busy`) is retried for 15 s. Completes only when the policy status is `applied` and the
    gateway is `connected` (60 s bounded wait). `waitForExitIpChange`: exit IP of the previous gateway (null for Direct)
    via `testConnection`, then polls the new gateway's `testConnection` until it differs (90 s).
  - AI-driven switches (nested commands of an AI step now carry `aiDriven: true` and the `runId`) are refused unless the
    gateway is `connected` at execution time. Added to the optional routed AI capabilities (core `ai-run.ts`) with
    routing hints.
  - `restoreRun(runId)`: unapplied records newest first, per device queue, through the gate; marks applied. Permanent
    failures (device gone, previous gateway deleted, egress/firewall feature off with a gateway to restore) are logged
    and marked applied (never silently Direct); transient failures stay unapplied and a backoff retry (5 s..5 min)
    runs `restorePending()` (records of runs no longer queued/running).
  - Finish: `AutomationRunExecutionService.finishRun` restores before the terminal transition (run still holds its
    device). Cancel: `AutomationRunnerService` restores after admitted target work settles, before writing Canceled.
    Restart: bootstrap restores each interrupted run before marking it failed, then `restorePending()`.
  - Preparation: `assertRunRoutesAvailable(definition, inputs)` runs before `prepareTarget` and again after it (device
    start can take a while): literal and workflow-input gateway names must exist and both features be on; step-output
    bindings are checked when the step runs. The permission recheck is the existing web reauthorization
    (`requiredPermissions`) in preparation.
- Android apps: `AndroidAppsEgressRouteService.setEgressRoute` gained an optional `{ beforeChange }`; the facade implements
  the port's `setEgressRoute` (returns `{ egressGatewayId, networkPolicyStatus, networkPolicyMessage }`);
  `ManagedAutomationApplication.egressGatewayId?` added.
- Core: `actionInputBindingType` treats `anyOf: [<type>, {type:'null'}]` as `<type>`, so the nullable `gateway` field can
  be bound to workflow inputs / step outputs in the editor.
- No orchestrator HTTP API change, so no OpenAPI regeneration (`pnpm openapi:check` passes).

**Web**
- `shared/contracts/egress-gateways.ts`: `EgressGatewayOption` exactly as specified in the note.
- `server/orchestrator/egress-gateways/options-actions.ts` (`'use server'`): `listEgressGatewayOptionsAction()` as
  specified (admins or `applications:use-egress-gateways`, `[]` when `feature.egress-gateways` is not effective, maps
  the orchestrator list to `{ id, name, state }`). `egressGatewayStateSchema` unexported.
- Action `actions/network/set-egress-gateway.action.tsx` (Network, route icon): route picker (Direct + gateways with
  their state), "Finish when" (connected / exit IP changed, hidden for Direct), notices for an unknown gateway name or a
  gateway that isn't connected, normalization drops the wait for Direct. Registered and given a presentation entry.

**Deviations / notes**
- The step stores the gateway **name** chosen in the picker (portable like device YAML); ids also work.
- Restore records are not deleted with run history.

Checks: orchestrator typecheck, lint, format, unit 2276/2276, integration 6/6; web lint, format, vitest 2511/2511; core
typecheck/format/node tests; `pnpm boundaries`, `pnpm deadcode`, `pnpm openapi:check` pass. Web `typecheck` fails only
in `server/orchestrator/applications/schemas.ts` (`egressRoute` missing from the web app schemas) — pre-existing at
96db20d1 and ticket 11's area.
