# 07 Device routing through the network policy module

Status: resolved
Type: task
Blocked by: 02, 06

Spec: ../spec.md (Routing model, Network policy module, Android apps module, Behaviour, stories 19-36, 44-46).
Design: ../design-notes.md (Firewall policy shape, Docker resources, Orchestrator HTTP API).

## What to build

- Network policy module builds the `egress` section from the device's gateway (via the egress contract) and
  sends a policy for routed devices in every access mode (Unrestricted = `enabled: false` + egress); the
  startup guard covers routed devices; reconcile/bootstrap includes routed devices.
- Android apps: store `egressGatewayId`; allocate and persist `networkIp` when the per-app network is
  pinned; create the container with the fixed IP; install the routed policy before the container starts
  (fixed IP) or keep the subnet startup guard until the live policy is in (legacy networks); a down gateway
  doesn't block start but adds a warning; gateway survives Recreate and profile changes; create-device
  accepts `egressGatewayId`; `PUT /android-apps/:id/egress-route` assigns/releases through the per-app
  policy gate (`AndroidAppsPolicyGate`), applying immediately to running devices; external devices refused;
  detail and list responses include `egressRoute`.
- Egress module's delete/feature blockers now see real device references (already via the column).
- Regenerate the OpenAPI contract.

## Acceptance criteria

- [ ] Assigning and releasing a route sends the right policy through the gate (spec).
- [ ] A route assigned before start is installed before the container starts (ordering spec).
- [ ] Unrestricted routed device gets a routing-only policy; restricted keeps its filtering plus egress.
- [ ] Recreate and profile switch keep the gateway; reused IP/subnet never keeps an old device's rules.
- [ ] Orchestrator tests, lint, typecheck, `pnpm openapi:check` pass.

Note (after wave 2): read the `## Answer` of tickets 04, 05, 06. Use `EGRESS_GATEWAYS` (`resolveEgressSection`
returns `{ gatewayId, gatewayIp, egressBridge, table } | null`; you add `sourceBridge` from
`DOCKER_EGRESS_NETWORKS.getBridgeInterface(device network)`; null => fail closed: keep/install a policy that
blocks the device's internet, never Direct). Register a route reapplier with `registerRouteReapplier` in
`onModuleInit` (re-apply the policies of the gateway's running devices through the per-app gate). Use
`getDeviceFixedIp`, `networkIpv4` and `disableIpv6` from ticket 04's container spec. Re-check both feature
flags inside the gate when assigning (ticket 05 race note). Firewall agent: a single PUT with a conflicting
egress section is a 400, so gateway-wide changes go through reconcile or per-device re-apply after the
gateway's section changed consistently.

## Answer

Branch `worktree-agent-a8529d3ddb055378d`, commit `b4b58984` (based on `74f75699`; the integration branch had not moved).

**Network policy** (`apps/orchestrator/src/network-policy/`)
- `NetworkPolicyTarget` gained `egressGatewayId: string | null` (required) and `networkIp?: string | null`.
  `requiresFirewallPolicy(app)` (`utils/network-policy.utils.ts`) = restricted or routed; used for every
  "must this device be enforced / fail closed" decision (apply, failClosed, retries, reconcile filter, start and
  recreate feature checks, applyStoredPolicy).
- `NetworkPolicyService` injects `EGRESS_GATEWAYS` and `DOCKER_EGRESS_NETWORKS` (`NetworkPolicyModule` imports
  `EgressGatewaysModule`). Policy per device:
  - Direct: as before (unrestricted -> remove).
  - Routed unrestricted: `{ enabled: false, allowCidrs: [], egress }`.
  - Routed restricted: the usual filtering plus `egress`.
  - Gateway unresolvable (`resolveEgressSection` null) or device bridge unknown (`getBridgeInterface` null):
    fail closed with `{ enabled: true, allowCidrs: <Rebroid defaults only>, no allowInternet, no egress }`.
  - `sourceBridge` = `getBridgeInterface(device network)`. A gateway whose state isn't `connected` still gets its
    route; the result carries `warning` (new optional `AppliedNetworkPolicy.warning`) and the message says so.
  - Firewall feature off + routed device -> `error` (fails closed like restricted).
- `guardStartup(app)` now returns `StartupGuard { token: string | null; warning }`. A routed device whose
  `networkIp` equals the network's current `getDeviceFixedIp` gets its full (non-startup) policy at the fixed IP
  before start (`token: null`); otherwise the subnet startup guard as before (legacy network, or the network
  changed since the container was created).
- Inventory `findRestrictedRuntimePolicyTargets` (name kept) now returns restricted **or routed** devices, so
  startup restore and `/network-policies/reconcile` snapshots include routed devices. Bootstrap's "unchanged"
  check compares `egressGatewayId` too.

**Android apps**
- Activation: after `createRuntimeBoundary`, `networkIp = deviceFixedIp(app)` (recomputed for every new container,
  null on legacy networks), container created with `networkIpv4: networkIp` and `disableIpv6: Boolean(egressGatewayId)`
  (retried once without the sysctl if the engine error mentions `disable_ipv6`, for kernels without IPv6);
  `networkIp` is persisted with the container id in the same reservation-guarded `advanceJob` patch.
- `startWithPolicy`: guard for every enforced device; no release when the full policy was pre-installed; a policy
  `warning` (gateway down) is logged as "Started without internet through the egress gateway" and the start goes on.
- New `AndroidAppsEgressRouteService` (`android-apps/network/services/`, exported from
  `AndroidAppsRuntimeNetworkModule`): `setEgressRoute(id, gatewayId | null)` runs in `AndroidAppsPolicyGate`,
  checks both feature flags and that the gateway exists when assigning, saves via
  `AndroidAppsStateWriter.saveEgressRoute` (bumps `networkPolicyRevision`, refused while Provisioning with
  `application_busy`), re-checks both flags after saving (restores the previous route and rethrows if one was turned
  off meanwhile), then `AndroidAppsNetworkPolicyService.applyStoredPolicy(id)` (now public; caller holds the gate; a
  running device whose policy fails is stopped). Releasing works with the features off.
  `reapplyGatewayRoutes(gatewayId)` is registered with `registerRouteReapplier` in `onModuleInit` (unregistered on
  destroy): per running device through the gate, not fail-closed (a refused write leaves current rules), and if any
  failed, one full `reconcileNetworkPolicies()` snapshot, then those devices again to record their status.
- `PUT /devices/:id/egress-route` `{ gatewayId: string | null }` -> `DeviceEgressRouteDto { egressRoute, networkPolicy }`.
- Create DTO: optional `egressGatewayId` (needs firewall + egress flags, unknown gateway -> 400 `validation`
  `fields: ['egressGatewayId']`); the factory stores it.
- Responses: `egressRoute?: { gatewayId, gatewayName, state } | null` (optional + nullable in OpenAPI, always sent)
  on device detail/list (`AndroidApplicationResponseDto`), summaries and gallery rows, via
  `AndroidAppsQueryService.withEgressRoutes(apps)` (uses `EGRESS_GATEWAYS.getGateway`). The route is set before the
  detail revision is hashed, so a gateway state change refreshes the detail. Missing gateway record -> state
  `container-stopped`. Applied-result hint for unrestricted routed devices mentions the gateway.
- Viewer policy result writes are also guarded by `egressGatewayId`.

**Deviations / notes**
- Path is `PUT /devices/:id/egress-route` (the controllers use `devices`, not `android-apps`).
- External devices are a separate table: the endpoint answers 404 for them.
- Clone does not copy the source's gateway (new device starts Direct).
- The fail-closed policy for an unresolvable gateway still allows DNS like any restricted policy (it has no egress
  section to drop non-gateway DNS).
- IPv6 is disabled in the container only for devices routed at creation; a route assigned later relies on the
  network's `EnableIPv6: false` and the agent's IPv6 drop.
- The automation port was not extended; ticket 08 can call `AndroidAppsEgressRouteService.setEgressRoute`.
- OpenAPI regenerated from a throwaway orchestrator (dist, 127.0.0.1:4917, scratch data, nonexistent Docker
  socket, stopped afterwards); only additions.
