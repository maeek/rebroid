# 10 Web: Networking section and egress gateway administration

Status: resolved
Type: task
Blocked by: 06

Spec: ../spec.md (stories 1-18, Web, Testing seam 3). Design: ../design-notes.md (Orchestrator HTTP API).
UI rules: apps/web/DESIGN.md, PRODUCT.md, memory prefs (grids fill the page, no state grouping, settings
full width, standard Notice, Firefox-safe CSS).

## What to build

- Administration navigation: new **Networking** group holding Firewall (moved from Device settings) and
  Egress gateways (feature-gated); Docker Networks stays under Server. Search/command palette entries.
- Egress gateways page (`/security/egress-gateways` or alongside Firewall's route family): grid with name,
  container, state, last exit IP (+country), device count; add form (name + running-container picker that
  hides Rebroid containers, notice that Rebroid attaches the container to an egress network and adds a
  router); rename; test connection (on demand, shows exit IP and country); delete refused with device
  list; unavailable notice with reason; platform admins only. Server actions/BFF + shared contracts in
  `apps/web/src/shared/contracts`; audit events for create, rename, delete, test.
- Internal route `POST /api/internal/egress-gateways/events` recording the container-replaced audit event.
- Feature management page shows the new flag and the firewall dependency; disable refusal lists devices.
- Playwright e2e against the mocked backend (follow existing operator journey specs) + vitest units.

## Acceptance criteria

- [ ] Networking nav, gateway list, form, test connection and blocked delete covered by e2e.
- [ ] Web tests, lint, typecheck pass; e2e run reported.

Note (after wave 2): HTTP API and DTOs are in the regenerated contracts (ticket 06 `## Answer`). Also:
- add a management link for the "Egress gateways" feature row in `featureDestination` (ticket 05 note);
- the restore dialog/report should show `warnings.egressRoutes` (ticket 09 `## Answer`: `restoreWarningsSchema`
  in `apps/web/src/server/orchestrator/backups/schemas.ts`, `RestoreReport` in
  `features/settings/backups/restore-backup-dialog.tsx`, `restoreResultWarnings` in
  `features/settings/backups/model/restore-presentation.ts`);
- state labels: Connected, Reconnecting, Container stopped, Tunnel down (docs/operations.md uses "Container stopped").

## Answer

Branch `worktree-agent-a23bcdb74f64f2b00`, commit `5ed46b98` (on 74f75699; integration tip unchanged at merge time).

- **Navigation**: `protected-navigation-config.ts` adds the **Networking** group (Firewall moved out of Device settings,
  Egress gateways gated by `feature.egress-gateways`); empty groups are dropped, so Networking hides when both features
  are off. Docker Networks stays under Server. Search entries derive from the nav config.
- **Page** `/security/egress-gateways` (`requireFeature('feature.egress-gateways')`, admin via the `/security` layout):
  `features/platform/pages/egress-gateways/` (`page-client.tsx`, grid, add/rename/delete dialogs, `egress-gateways-api.ts`
  seam, `egress-gateways-preview.tsx` in-memory fixture). List polls every 10 s; test runs only on request.
- **Server**: `server/orchestrator/egress-gateways/{client,schemas,actions,events}.ts`. Actions:
  `listEgressGatewaysAction`, `listEgressGatewayCandidatesAction`, `createEgressGatewayAction`,
  `renameEgressGatewayAction`, `deleteEgressGatewayAction`, `testEgressGatewayAction` (all `requireAdmin`, ActionResult,
  audit category `network`, actions `egress_gateway.create|rename|delete|test`). Internal route
  `POST /api/internal/egress-gateways/events` records `egress_gateway.container_replaced` (actor "Orchestrator").
- **DTOs**: `shared/contracts/egress-gateways.ts` (`EgressGateway`, `EgressGatewayState`, `EgressGatewayList`,
  `EgressGatewayCandidate(s)`, `CreateEgressGatewayInput`, `EgressGatewayExitIpTest`, `EgressRoutedDevice`).
- **For ticket 11**: `shared/model/network/egress-gateway-state.ts` exports `egressGatewayStatePresentation(state)`
  (label/tone/routesTraffic/description for Connected, Reconnecting, Container stopped, Tunnel down),
  `exitCountryName(code)` and `exitLocationLabel(ip, country)`. Refusals that name devices reach the client as
  `ActionError.devices` (`{id,name}[]`), parsed from the orchestrator body `details.devices` in
  `OrchestratorRequestError.details.devices`. Refusal links point to `/devices/<id>?view=network`.
- **Features**: `featureDestination` links the enabled flag to the page; `updateFeatureFlagsAction` now returns an
  ActionResult so the `egress_gateways_in_use` refusal shows a warning Notice listing devices (links to their Network tab).
- **Restore**: `restoreWarningsSchema.egressRoutes`, `egressRouteWarning()` in `restore-presentation.ts`, shown in the
  restore dialog report and result warnings.
- **Checks**: web vitest 512 files / 2501 tests pass; lint, typecheck, root format:check pass. Playwright
  `e2e/egress-gateways.spec.ts` 12/12 pass (chromium + mobile-chromium) against
  `/skeleton-contract-test?editor=egress-gateways[-unavailable|-empty|-loading]`. Run with the cached headless shell 1255
  because the pinned 1259 browser is not installed.
