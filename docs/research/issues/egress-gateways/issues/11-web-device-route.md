# 11 Web: Internet route on devices, grid icon, overview line, definition YAML

Status: resolved
Type: task
Blocked by: 07

Spec: ../spec.md (stories 19-34, 57). Design: ../design-notes.md (Device definition YAML, HTTP API).

## What to build

- Device Network tab: **Internet route** section (Direct / Through an egress gateway + picker with states,
  connection-drop notice, Rebroid-services-and-local-addresses-direct note, unreachable gateway Notice,
  Approved-destinations-with-only-local-addresses hint, permission message, hidden for external devices).
- Create-device form field (Direct by default).
- Devices grid: key icon next to a routed device with tooltip (gateway name + state), warning colour when
  down. Device Overview line with gateway name + state linking to the Network tab.
- Device definition YAML (`apps/web/src/features/applications/definition/device-definition.ts`): optional
  `network.egressGateway` by name (one `specSections` entry, serializer, mapper); export it; import maps
  unknown/unavailable to Direct, listed in the not-applied notice. Document the field where the format is
  documented.
- Server actions/BFF, shared contracts, audit for route changes; Playwright e2e + vitest.

## Acceptance criteria

- [ ] e2e: Internet route incl. permission, unreachable, hidden-for-external, Approved-destinations hint;
      create-device field; grid icon + tooltip; Overview line.
- [ ] Definition spec: export, import known, import unknown -> Direct with notice.
- [ ] Web tests, lint, typecheck pass.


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

## Answer

Branch `worktree-agent-a0031d3096760b966`, commit `4797c6de` (on 96db20d1; integration branch had nothing new to merge).

- Shared options action as agreed with 08: `EgressGatewayOption` in `apps/web/src/shared/contracts/egress-gateways.ts`, `listEgressGatewayOptionsAction` in `apps/web/src/server/orchestrator/egress-gateways/options-actions.ts` (platform admin or `applications:use-egress-gateways`; `[]` when `feature.egress-gateways` is off). `egressGatewayStateSchema` is now used by the application schemas. The base typecheck failure (`egressRoute` missing from three contract schemas) is fixed.
- `setEgressRouteAction(deviceId, gatewayId | null)` needs `configure-egress` + `use-egress-gateways`, refuses a gateway while the feature is off, maps orchestrator 400 to a `gatewayId` field error, audits `application.network.route` ("Change internet route"). Create accepts `egressGatewayId` under the same checks.
- Network tab: Internet route section inside the existing network form (one save bar; policy saves first, then route). Shown while the feature is on or the device is still routed. Unreachable warning Notice, connection-drop Notice, "gateway carries no traffic" hint for Approved destinations with only local addresses, permission message for accounts without `use-egress-gateways`. Accounts without `configure-egress` see the existing "Network access settings unavailable" notice; the route still shows on Overview and in app info. External devices have no Network tab.
- Wording per spec comment 7: local addresses connect directly only "on networks this server is attached to".
- Grid: key icon (`shared/ui/network/egress-route-key.tsx`) in gallery tile caption and list row, tooltip "Internet through <name> · <state>", warning colour when the gateway does not route traffic.
- Definition: `spec.network.egressGateway` by name; import maps unknown name, unloadable list, feature off, missing permission to Direct and lists it as not applied. Documented in `docs/user-guide.md` (Export and import).
- Tests: vitest (options, route action, create gating, network form, definition, model), e2e `apps/web/e2e/device-egress-route.spec.ts` (preview params `?editor=app-resource&view=network&egress=routed|unreachable|no-permission`).
- Pre-existing e2e failure not caused by this ticket: `editor-layout.spec.ts` "create app keeps its action in the phone summary bar" (the phone summary dock is `max-lg:hidden` until the form is edited).
