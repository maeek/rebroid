# Egress gateways: implementation design notes

Companion to `spec.md`. These are the concrete interface decisions the tickets share. When a ticket
needs to deviate, update this file and say so in the ticket's `## Comments`.

## Identifiers and ranges (owned by `@rebroid/core/firewall/policy`)

- Feature flag: `feature.egress-gateways` (owner `network-policy`, depends on `feature.firewall`,
  `defaultEnabled: true`, `disablePolicy: 'block_new'`). Disabling it or `feature.firewall` is refused
  with `409 egress_gateways_in_use` and `details.devices: [{ id, name }]` while any device has a gateway.
- Permission: `applications:use-egress-gateways` (category `network-access`, name "Use egress gateways",
  description "Route devices you can configure through an egress gateway."). Assigning a gateway needs it
  **and** `applications:configure-egress`. Managing gateways is platform-admin only (enforced in web).
- Policy routing constants exported from core:
  - `EGRESS_RULE_PRIORITY_MAIN = 15200` (rule 1: `lookup main suppress_prefixlength 0`)
  - `EGRESS_RULE_PRIORITY_GATEWAY = 15201` (rule 2: `lookup <table>`)
  - owned rule priority range `15200..15299`
  - owned table range `EGRESS_ROUTE_TABLE_MIN = 52000` .. `EGRESS_ROUTE_TABLE_MAX = 52999`
  - `egressRouteTable(slot)` = `52000 + slot`, slot `0..999`, stored per gateway (`routeTableSlot`).
- Interface names: Linux names, `^[a-zA-Z0-9_.-]{1,15}$`.

## Firewall policy shape (core)

```ts
interface FirewallPolicyEgress {
  gatewayIp: string;      // IPv4 of the VPN container on the egress network
  egressBridge: string;   // host bridge interface of the egress network
  sourceBridge: string;   // host bridge interface of the device's per-app network
  table: number;          // 52000..52999
}
interface FirewallPolicy { ...existing; egress?: FirewallPolicyEgress }
```

- A policy with `egress` is installed whether `enabled` is true (restricted modes) or false
  (Unrestricted). `enabled: false` + `egress` = routing + fail-closed rules, no destination filtering.
  The orchestrator sends such a policy for an Unrestricted routed device (today it sends none).
- `startup: true` policies never carry `egress`. A routed device with a fixed IP gets its normal
  (non-startup) policy, `containerIp` = the fixed IP, installed before the container starts.
- Validation (`validatePolicy` / `validatePolicies`): reject malformed `egress` (bad IPv4, bad interface
  names, table outside range, `sourceBridge === egressBridge`), and in `validatePolicies` reject two
  policies that share a `table` with a different `gatewayIp` or `egressBridge`, or share an
  `egressBridge` with a different table. The agent's single-policy `apply` must check the same
  conflict against the policies it already holds.

## Host rules installed by the firewall agent (per routed policy)

iptables (`DOCKER-USER` or `FORWARD` anchor, same `REBROID_FW` root chain, same atomic `iptables-restore`):

```
# per-device chain RB_EG_<same suffix as RB_APP_>, jumped first for the device
-A REBROID_FW -s <ip> -i <sourceBridge> -j RB_EG_X
  -A RB_EG_X ! -o <egressBridge> -p udp --dport 53 -j DROP      # no local / Docker / host DNS
  -A RB_EG_X ! -o <egressBridge> -p tcp --dport 53 -j DROP
  -A RB_EG_X -o <egressBridge> -j RETURN                         # internet via the gateway
  -A RB_EG_X -d <each LOCAL_NETWORK_CIDRS> -j RETURN             # local addresses stay direct
  -A RB_EG_X -j DROP                                             # fail-closed layer 2
-A REBROID_FW -s <ip> -i <sourceBridge> -j RB_APP_X              # only when enabled (existing chain)
-A REBROID_FW -s <ip> -i <sourceBridge> -o <egressBridge> -j ACCEPT          # ahead of Docker isolation
-A REBROID_FW -d <ip> -i <egressBridge> -o <sourceBridge> -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
```
For a routed policy the existing `-A REBROID_FW -s <ip> -j RB_APP_X` jump is replaced by the
`-i <sourceBridge>` form above. Note the existing restricted-mode DNS RETURN rules in `RB_APP_X`
are harmless here because `RB_EG_X` already dropped non-gateway DNS. Plus an INPUT anchor
`REBROID_FW_IN` (`-I INPUT 1 -j REBROID_FW_IN`, committed in the same filter batch) dropping
`udp/tcp dport 53` from `<ip>` on `<sourceBridge>`, and ip6tables `REBROID_FW6` jumped from the same
anchor chain dropping everything arriving on `<sourceBridge>` (IPv6 off for routed devices).

nftables adapter: the same semantics in `table inet rebroid_fw` (forward + input chains); Podman's
netavark does not isolate networks, so no accept rule is needed; document that in a code comment.

Routing (iproute2, `ip -batch -`):
```
ip rule add from <ip> iif <sourceBridge> priority 15200 lookup main suppress_prefixlength 0
ip rule add from <ip> iif <sourceBridge> priority 15201 lookup <table>
ip route replace default via <gatewayIp> dev <egressBridge> table <table>
ip route replace unreachable default metric 4278198272 table <table>
rp_filter: write 2 to /proc/sys/net/ipv4/conf/<egressBridge>/rp_filter (loose, egress bridges only)
```

Reconcile order (one `adapter.reconcile(policies)`):
1. delete owned ip rules (priority 15200..15299) and flush owned tables (52000..52999) that are not desired
   (anything in the owned range the agent didn't install is removed; rules outside it are untouched);
2. commit iptables (drop rules + accepts) atomically;
3. add desired ip rules / routes / rp_filter;
4. retire stale chains (existing behaviour).
So every partial state fails closed: drop before routes on install, routes removed before drop rules.
A failed step throws; the existing `commit()` rollback reinstalls the last committed policies,
routes included. Startup `FirewallPolicyCommands.restore` reinstalls routes from the saved policies.

## Egress adapter (`apps/egress-adapter`, image built by the orchestrator from source, like gapps-patcher)

- Runs with `NetworkMode: container:<vpn container id>`, `CapAdd: [NET_ADMIN, NET_RAW]`, `CapDrop: [ALL]`,
  no mounts, no Docker socket, no secrets, `ReadonlyRootfs` with a tmpfs at `/run/egress-adapter`,
  labels `com.rebroid.managed=true`, `com.rebroid.component=egress-adapter`,
  `com.rebroid.egress-gateway-id=<id>`. Name: `<resource prefix>-egress-adapter-<gateway id short>`.
- Env: `EGRESS_MAC` (MAC of the VPN container's egress-network interface), `EGRESS_SUBNET` (egress
  network CIDR), `EGRESS_HOST_IP` (egress network gateway = host bridge address), `DOCKER_MACS` (comma
  list of MACs of every Docker-managed interface of the VPN container, egress included),
  `CHECK_INTERVAL_SECONDS` (default 5).
- Behaviour: resolve interface names from MACs (`/sys/class/net/*/address`); require
  `/proc/sys/net/ipv4/ip_forward` = 1 (new netns inherit it from the host on Docker hosts; try to set it,
  report unhealthy if still 0); install and every interval restore:
  - filter `REBROID_EGRESS` jumped from `FORWARD` position 1: drop `-i <egress> -o <each docker if>`
    (covers tunnel fallback and device-to-device hairpin), accept `-i <egress>`, accept
    `-o <egress> ctstate RELATED,ESTABLISHED`;
  - nat `REBROID_EGRESS_NAT` jumped from `POSTROUTING` position 1: `-o <each docker if> -j RETURN`,
    `-s <EGRESS_SUBNET> -j MASQUERADE`.
- Health file `/run/egress-adapter/status.json`: `{ "rules": bool, "route": "tunnel"|"docker"|"none",
  "forwarding": bool, "checkedAt": iso }`, route from
  `ip route get 1.1.1.1 from <EGRESS_HOST_IP> iif <egress if>` (`docker` when the output device is a
  Docker interface, `none` when unreachable). `HEALTHCHECK` exits 0 only when all good.
- Exit IP test: the orchestrator `exec`s `egress-adapter exit-ip <url>` in the adapter
  (default URL `https://ipinfo.io/json`, orchestrator config `EGRESS_EXIT_IP_URL`), which prints
  `{ "ip": "...", "country": "..." }` (country may be null).

## Docker resources

- Egress network: name `<prefix>-egress-<gateway id short>`, bridge driver, `EnableIPv6: false`,
  explicit bridge name option `com.docker.network.bridge.name = rbeg<slot>` (<=15 chars), labels
  `com.rebroid.managed=true`, `com.rebroid.component=egress-network`, `com.rebroid.egress-gateway-id`.
  Subnet pinned the same way as device networks. The VPN container is attached with a fixed IP
  (first host after the gateway).
- Per-app device networks are created with `EnableIPv6: false` and a pinned subnet: create without IPAM
  config, read the allocated subnet/gateway, remove, re-create with `IPAM.Config = [{ Subnet, Gateway,
  IPRange: <upper half of the subnet> }]` (retry on pool conflicts). The device's fixed IP is the first host
  after the gateway (outside `IPRange`, so dynamic attachments such as the orchestrator and display sidecar
  never take it). Existing unpinned networks keep working: such a device has no fixed IP, and a routed
  start falls back to the subnet-wide startup guard until its live policy is installed (fails closed).
- Bridge interface of a network: `Options['com.docker.network.bridge.name']` or `br-<id[:12]>` on Docker;
  Podman's compat inspect may report it differently (`network_interface`) — expose
  `getBridgeInterface(networkName)` that handles both, or returns null (feature unavailable for that host).
- Host capability: bridge networking available (rootful engine, bridge driver, bridge interface
  resolvable). Expose it through a port the egress module reads; the Egress gateways page shows the
  reason when unavailable.

## Gateway states

- `container-stopped`: the named VPN container is missing or not running.
- `reconnecting`: the container runs but the adapter is starting, or unhealthy for less than 30 s after
  having been healthy.
- `tunnel-down`: the adapter reports `route !== 'tunnel'`, missing rules or no forwarding for 30 s or more,
  or the adapter can't be started.
- `connected`: VPN container running and adapter healthy.

## Orchestrator HTTP API (web BFF consumes these through the generated contracts)

- `GET /egress-gateways` -> `{ availability: { available: boolean, reason: string | null }, gateways: EgressGatewayDto[] }`
  `EgressGatewayDto = { id, name, sourceType: 'container', containerName, containerId: string | null,
  state, lastExitIp: string | null, lastExitCountry: string | null, lastTestedAt: string | null,
  deviceCount: number, createdAt, updatedAt }`
- `GET /egress-gateways/candidates` -> `{ containers: [{ id, name, image, state }] }` (running containers,
  excluding anything labelled `com.rebroid.managed=true` and Rebroid's own services).
- `POST /egress-gateways` `{ name, containerName }` -> `EgressGatewayDto`
- `PATCH /egress-gateways/:id` `{ name }` -> `EgressGatewayDto`
- `DELETE /egress-gateways/:id` -> 204, or `409 egress_gateway_in_use` with `details.devices: [{ id, name }]`
- `POST /egress-gateways/:id/test` -> `{ exitIp, country, testedAt }`
- Container ID changes: the orchestrator `POST {WEB_INTERNAL_URL}/api/internal/egress-gateways/events`
  (internal secret, like `/api/internal/backups/uploaded`) with
  `{ type: 'container-replaced', gatewayId, gatewayName, previousContainerId, containerId, at }`;
  web records an audit event. Best effort; never blocks routing. If `WEB_INTERNAL_URL` is unset, log only.
- `PUT /android-apps/:id/egress-route` `{ gatewayId: string | null }` -> `DeviceEgressRouteDto`
  (web checks both permissions; orchestrator re-checks the feature flags and that the device is managed).
- Device detail and list/summary/catalog rows gain
  `egressRoute: { gatewayId: string, gatewayName: string, state } | null` (null = Direct).
- Create device DTO gains optional `egressGatewayId: string | null`.

## Schema (orchestrator migration `1800000011000-add-egress-gateways.ts`)

- `egress_gateways(id varchar PK, name text NOT NULL UNIQUE, sourceType varchar NOT NULL DEFAULT 'container'
  CHECK (sourceType IN ('container')), containerName text NOT NULL, lastContainerId text,
  egressNetworkName text NOT NULL, gatewayIp text, routeTableSlot integer NOT NULL UNIQUE,
  lastExitIp text, lastExitCountry text, lastTestedAt datetime,
  createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')))`
- `android_devices` + `egressGatewayId varchar NULL REFERENCES egress_gateways(id)` (no cascade; delete
  is refused while referenced) + `networkIp text NULL` (fixed IP on the per-app network).
- `automation_run_egress_restores(id varchar PK, runId varchar NOT NULL, deviceId varchar NOT NULL,
  previousGatewayId varchar NULL /* NULL = Direct */, applied boolean NOT NULL DEFAULT 0,
  createdAt datetime NOT NULL DEFAULT (datetime('now')), appliedAt datetime NULL)`, index on `(applied, runId)`.

## Automation step

- `uses: 'container.network.setEgressGateway'`, label "Set egress gateway", input
  `{ gateway: string | null /* gateway name or id; null = Direct */, waitForExitIpChange?: boolean }`,
  `requiredPermissions: ['automations:manage-network', 'applications:use-egress-gateways']`.
- Before switching: write a restore record (device, previous gateway or Direct) unless the run already
  has one for that device. On finish / cancel / interrupted-run recovery: apply unapplied records in
  reverse creation order (through the per-app policy gate) and mark applied.
- Completes only when the policy is installed and the gateway is `connected` (bounded wait, then fail).
  `waitForExitIpChange`: test the exit IP before and poll after until it differs (bounded).

## Device definition YAML

- Optional `network.egressGateway: <gateway name>` — by **name**, because gateway ids are random per
  server and names are what admins share. Export writes the current gateway's name (omitted for Direct).
  Import: unknown or unavailable name (or no permission / feature off) -> Direct, listed in the form's
  not-applied notice.

## Backup and restore

- Gateway rows are restored with `lastContainerId = NULL`; devices **keep** their gateway (fail closed:
  never silently Direct). After restore the egress module re-discovers the container by name at startup and
  re-creates the egress network and adapter; if the container doesn't exist the gateway shows
  `container-stopped` and its devices have no internet until an admin acts.
- Device `networkIp` is cleared by the staged preparer (per-app networks are re-created on the new host).
- Unapplied `automation_run_egress_restores` are applied in the staged database (device gateway set back to
  the previous one, record marked applied), since interrupted runs don't resume after a restore.

## Coordinator constraints (added during implementation)

- Schema changes only as NEW migrations after `1800000010000` (orchestrator) and after the current web
  version. Never edit the initial migration or `1800000010000`.
- Fixture-migration tests iterate over every committed fixture directory under
  `test/fixtures/releases/*/`; never hard-code `v0.8.0` (it will be replaced by v0.7.0 fixtures).
- Never hold Docker volume locks or the engine mutation queue (`engine.mutate`) for long-running work
  (adapter image build, `exit-ip` exec, health polling). Only short engine mutations go through the queue.

## Changes after the namespace lab (ticket 01; supersede the sections above)

- No `rp_filter` write at all (strict mode passes thanks to the `iif` gateway rule; `/proc/sys` is read-only).
- Missing egress bridge: install only `unreachable default` in that gateway's table (plus the device
  rules and drop chain), log it, don't fail the commit. The egress module re-applies (reconciles) the
  policies of a gateway's devices whenever it (re)creates the egress network or the gateway IP changes.
- Agent `/v1/health` gains `egressRouting: { supported: boolean, reason: string | null }`; unsupported on
  the nftables adapter when the engine isolates networks (e.g. Docker's nftables backend). The egress
  module's availability = bridge networking capability && agent reachable && `egressRouting.supported`.
- Agent: periodic (30 s) check of owned ip rules/routes against committed state; restore on drift.
- Adapter: keep `ip rule add to <EGRESS_SUBNET> lookup main priority 100` (restored like the iptables rules);
  health also checks `ip route get <EGRESS_HOST_IP> from 1.1.1.1 iif <tunnel-side if>` resolves to the egress
  interface (field `replyRoute: boolean` in status.json); accept related ICMP in OUTPUT to the egress
  interface; TCP MSS clamp to PMTU on forwarded SYN and SYN-ACK in the mangle table.
