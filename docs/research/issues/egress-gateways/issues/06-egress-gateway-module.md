# 06 Orchestrator egress gateway module

Status: resolved
Type: task
Blocked by: 04, 05

Spec: ../spec.md (New orchestrator egress gateway module, Gateway states, Behaviour, Testing seam 2).
Design: ../design-notes.md (Gateway states, Orchestrator HTTP API, Egress adapter, Docker resources).

## What to build

New `apps/orchestrator/src/egress-gateways/` deep module with a small exported contract
(`egress-gateways/contracts/`): commands create, rename, delete, test connection; queries list with state
and device counts, get gateway, and `resolveEgressSection(gatewayId)` (for the network policy module, ticket 07).
It owns records (slot allocation for `routeTableSlot`), the egress network, attaching the VPN container
with a fixed IP, the adapter lifecycle, watching Docker events for the container by name (re-attach and
re-create the adapter after recreate/restart, record container ID change + POST the web internal event),
periodic health -> states, startup reconciliation, and cleanup on delete. Uses only Docker contracts and
`DockerModule`. Feature-gated by `feature.egress-gateways`; availability from the host capability.
Controllers + DTOs for the HTTP API in the design notes; regenerate the orchestrator OpenAPI contract
(`pnpm openapi:generate --contract=orchestrator --fetch` against a locally started orchestrator with
`ENABLE_API_DOCS=true`, or the equivalent offline route the repo supports).

Do not implement device route assignment here (ticket 07), but expose what 07 needs.

## Acceptance criteria (specs with fake Docker ports, like network policy service spec)

- [ ] Create attaches the container and starts the adapter; delete removes adapter + network + record.
- [ ] Delete refused with the device list while devices use the gateway.
- [ ] Docker events for a recreated container re-attach it, re-create the adapter, record the ID change.
- [ ] State transitions per the design notes (with a fake clock).
- [ ] Test connection stores and returns exit IP and country; only runs on request.
- [ ] OpenAPI contract regenerated and `pnpm openapi:check` passes; orchestrator tests, lint, typecheck pass.

Note: keep adapter builds, exec and health polling outside `engine.mutate`; see design-notes "Coordinator constraints".

Note (after wave 1): build on the existing `apps/orchestrator/src/egress-gateways/egress-gateways.module.ts`
and `EgressGatewaysRepository` (ticket 05), the Docker ports `DOCKER_EGRESS_NETWORKS`,
`DOCKER_EGRESS_ADAPTER`, `HOST_BRIDGE_NETWORKING` (ticket 04, see its `## Answer`), the error code
`egress_gateway_in_use` (already exists). Availability also needs the agent's `/v1/health`
`egressRouting.supported` (ticket 13 adds it in parallel; read it defensively: missing field = supported
only if the adapter isn't `nftables`). Re-apply the policies of a gateway's devices after (re)creating its
egress network or when its gateway IP/bridge changes — expose a hook ticket 07 implements (e.g. an
`EGRESS_ROUTE_REAPPLY` port the android-apps side binds), since device policy application lives there.

## Answer

Branch `worktree-agent-aef903f0279e9f7b4`, commit `1c7edf2a` (based on `539e7257`).

Built in `apps/orchestrator/src/egress-gateways/`:

- **Contract** `contracts/egress-gateways.port.ts`: token `EGRESS_GATEWAYS` (bound with `useExisting` to
  `EgressGatewaysService`, exported from `EgressGatewaysModule`), `EgressGatewaysPort` with `list()`,
  `getGateway(id)`, `findGateway(idOrName)` (id first, then exact name; for automations and YAML import),
  `getAvailability()`, `listCandidates()`, `create({ name, containerName })`, `rename(id, name)`, `delete(id)`,
  `testConnection(id)`, `resolveEgressSection(gatewayId)` -> `{ gatewayId, gatewayIp, egressBridge, table } | null`
  (caller adds `sourceBridge`; null = gateway missing or no address yet, caller must fail closed), and
  `registerRouteReapplier((gatewayId) => Promise<void>)` -> unregister. Types `EgressGatewayView`,
  `EgressGatewayState`, `egressGatewayStates`, `EgressGatewaysAvailability`, `EgressGatewaySection`,
  `EgressRouteReapplier`.
- **Supervisor** (`services/egress-gateway-supervisor.service.ts`): per gateway, watches Docker events for the
  container name; on resync/events (1 s debounce) finds the container, records an ID change (+ best-effort
  `POST {WEB_INTERNAL_URL}/api/internal/egress-gateways/events` `container-replaced` when a previous ID existed),
  ensures the egress network (creating it if missing), attaches the container with the fixed IP, reads its
  interfaces and (re)runs the adapter when the container was restarted/replaced, the MACs changed, or the
  adapter is missing. Polls adapter health every 5 s, full reconcile every 60 s, retry backoff 5 s..5 min,
  fresh adapter after 5 min of `tunnel-down`. After (re)creating the egress network or when the gateway IP or
  bridge changes it calls the registered reappliers. Startup (`onApplicationBootstrap`) re-discovers every
  gateway by name (covers restore: `lastContainerId = NULL` records without an event).
- **States** (`utils/egress-gateway-health.ts`, pure, fake-clock spec): adapter (re)start -> `reconnecting`;
  healthy -> `connected`; unhealthy (or starting) < 30 s -> `reconnecting`, >= 30 s -> `tunnel-down`; adapter
  can't be started / bring-up fails -> `tunnel-down`; container missing/not running -> `container-stopped`.
  Healthy = running, status `rules && forwarding && route === 'tunnel'`, HEALTHCHECK not `unhealthy`,
  status `checkedAt` < 60 s old. Before the first check a gateway reports `reconnecting`.
- **Availability** (`services/egress-gateway-availability.service.ts`): both features on, `HOST_BRIDGE_NETWORKING`
  available, agent `/v1/health` reachable and ok, `egressRouting.supported` (missing field: supported unless
  `adapter === 'nftables'`). Reason strings are operator text.
- **HTTP** (`controllers/egress-gateways.controller.ts`, tag `egress-gateways`, under `/api/v1`):
  `GET /egress-gateways` -> `EgressGatewayListDto`; `GET /egress-gateways/candidates` -> `{ containers }`
  (also hides containers already used by a gateway); `POST /egress-gateways` `{ name, containerName }` -> 201
  `EgressGatewayDto`; `PATCH /egress-gateways/:id` `{ name }`; `DELETE /egress-gateways/:id` -> 204 or 409
  `egress_gateway_in_use` + `details.devices`; `POST /egress-gateways/:id/test` -> 200
  `{ exitIp, country, testedAt }`. `RequiresFeature('feature.egress-gateways')` on create, candidates and test;
  list, rename and delete work while the feature is off (block_new).
- Errors use existing codes only: `validation` (400, `fields`), `conflict` (409: name or container taken,
  no free slot), `not_found`, `unavailable` (503: host unavailable with the reason, or exit IP test failed),
  `egress_gateway_in_use`.
- Config `EGRESS_EXIT_IP_URL` -> `app.egressGateways.exitIpUrl` (default `https://ipinfo.io/json`), documented in
  `docs/configuration.md`.

Decisions / deviations:

- Reapply hook is a registration (`registerRouteReapplier`) instead of an `EGRESS_ROUTE_REAPPLY` token, because
  network policy / android-apps will import `EgressGatewaysModule` (a token bound there would be a module cycle).
  Ticket 07 registers its reapplier in `onModuleInit` and unregisters on destroy.
- `FirewallAgentClientService` moved into `network-policy/firewall-agent-client.module.ts`
  (`FirewallAgentClientModule`), imported and re-exported by `NetworkPolicyModule`, so `EgressGatewaysModule` reads
  agent health without importing `NetworkPolicyModule` (07 can import `EgressGatewaysModule` from network policy).
  The client's response schema gained an optional `egressRouting` (malformed -> ignored).
- Create allocates the lowest free slot, generates the id, creates the network first, then inserts the record
  with `gatewayIp` (network removed if the insert fails); creates and deletes are serialized in-process.
  One container can back only one gateway.
- Delete: device check -> stop supervision -> remove adapter -> remove network -> delete record; if the record
  delete hits the FK (a device took the gateway meanwhile) or cleanup fails, supervision resumes (network and
  adapter come back, reapply runs) and the error/409 is returned.
- `egressBridge` = the bridge reported by the last network inspect, else `rbeg<slot>`.
- Supervision runs regardless of the feature flag (existing gateways keep working under block_new).
- The web event is posted whenever `app.webInternalUrl` and the shared secret are set (the config always has a
  default URL, so "unset -> log only" is not distinguishable); failures are logged only.
- OpenAPI regenerated from a throwaway orchestrator (scratch data dir, port 4917); only additions versus ticket
  05's hand edits.
