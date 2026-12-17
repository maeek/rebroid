# 02 Firewall policy egress section and agent routing

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Routing model, Fail-closed layers, Host requirements, Testing seam 1).
Design: ../design-notes.md (Identifiers and ranges, Firewall policy shape, Host rules).

## What to build

- `packages/core/src/firewall/policy.ts`: optional `egress` section, constants, validation (single policy
  and cross-policy conflicts). Tests in `policy.spec.ts`.
- `apps/firewall-agent`: both adapters install, reconcile and roll back the policy routing, the
  `RB_EG_` drop chain, DNS block (FORWARD and INPUT), IPv6 drop, bridge accept + return accept, loose
  rp_filter on egress bridges, ordered as in the design notes. Stale rules in the owned priority/table range
  are removed; rules outside it are left alone. Startup recovery reinstalls routes. `apply` rejects a policy
  whose egress section conflicts with held policies (400). HTTP contract otherwise unchanged.

## Acceptance criteria (fake command runner, through the HTTP server / policy commands)

- [ ] An egress policy installs both ip rules (matching IP and bridge), the table with default via the
      gateway and the unreachable default, the drop chain, rp_filter and the accept rules.
- [ ] Drop rules are committed before routes are added; on removal routes go first, then drop rules.
- [ ] A failed commit leaves the previously committed routes and rules in place (rollback reinstalls them).
- [ ] Stale rules/tables in the owned range are removed; others untouched.
- [ ] Startup recovery reinstalls routes from saved policies.
- [ ] Unrestricted routed policy (`enabled: false` + `egress`) installs routing and fail-closed rules only.
- [ ] `pnpm turbo run test --filter=@rebroid/core` and the firewall-agent tests, lint, typecheck pass.

## Answer

Branch `worktree-agent-ac3e84b1cd3297fe0`, commit `d2081b7c`.

**Core (`@rebroid/core/firewall/policy`)**
- `FirewallPolicyEgress` and optional `FirewallPolicy.egress`. Constants: `EGRESS_RULE_PRIORITY_MAIN`,
  `EGRESS_RULE_PRIORITY_GATEWAY`, `EGRESS_RULE_PRIORITY_MIN/MAX` (15200..15299),
  `EGRESS_ROUTE_TABLE_MIN/MAX` (52000..52999), `EGRESS_UNREACHABLE_METRIC`. Helpers:
  `egressRouteTable(slot)` (throws `RangeError` outside 0..999), `egressChainName(appId)` (`RB_EG_<suffix>`),
  `assertCompatibleEgress(policies)`.
- `validatePolicy` rejects with "Invalid egress route." a bad IPv4 (CIDR form included), interface names that
  aren't Linux names (`.`/`..` too), `sourceBridge === egressBridge`, `gatewayIp === containerIp`, a table outside
  the range or not an integer. A startup policy with `egress` fails as "Invalid startup policy."
- `validatePolicies` (and therefore the agent's store load and `/v1/reconcile`) rejects "Conflicting egress
  route." for a shared table with a different gateway IP or egress bridge, or an egress bridge on two tables.

**Firewall agent**
- New `src/egress-routing.ts` (`EgressRouting`): reads `ip -j -4 rule show` / `ip -j -4 route show table all`,
  `removeStale` deletes owned-priority rules and owned-table routes that aren't desired (flushes undesired tables),
  `install` sets rp_filter, then `route replace` (default via the gateway, unreachable default) and only then the
  missing `rule add` lines, all through `ip -batch -`. Rules outside the owned priorities and tables outside the
  owned range are never touched. Without iproute2 and with no routed policy, routing is skipped.
- Both adapters: step 1 `removeStale`, step 2 the forwarding rules (atomic), step 3 `install`, step 4 retire stale
  chains (now `RB_APP_*` and `RB_EG_*`, plus `REBROID_FW_IN`/`REBROID_FW6` when no routed policy remains).
  iptables rules are exactly as in the design notes (`-s ip -i sourceBridge` on every routed jump, RB_EG chain,
  RB_APP only when enabled, accept + conntrack return accept, `REBROID_FW_IN` jumped from `INPUT 1` in the same
  batch, `REBROID_FW6` in ip6tables). nftables: same semantics in `inet rebroid_fw` forward + input chains, IPv6 drop
  via `meta nfproto ipv6`, no accept rule (comment explains netavark doesn't isolate).
- `apply`/`refresh` check `assertCompatibleEgress` against held policies (other ids) → 400; `reconcile` checks the
  merged set too.

**Decisions / deviations**
- `commit()` used to roll back only when the store rename failed after a successful install. Now the adapters
  throw `PartialFirewallUpdateError` (exported from `firewall.ts`) when they fail after changing the host (an
  `ip -batch` or `sysctl -w` was attempted, or a restore/nft script succeeded), and `commit()` rolls back on that
  too. A failure before any host change behaves as before (no rollback, health stays ready).
- rp_filter: the agent reads `sysctl -n net/ipv4/conf/{all,<egressBridge>}/rp_filter` and writes `2` to the bridge
  only when the effective value (the max) is strict (1). Hosts already loose or off need no write, which matters
  because Docker mounts `/proc/sys` read-only in the agent container: on a strict host the write fails and the
  policy commit fails closed. The deployment needs a writable `/proc/sys/net` for strict hosts (not changed here).
- IPv6: `REBROID_FW6` is jumped from the same anchor when ip6tables has it, else from `FORWARD` (Docker creates
  `DOCKER-USER` for IPv6 only with ip6tables on). ip6tables is only listed when needed; a host whose ip6tables can't
  be read fails a routed policy.
- `deploy/app/Dockerfile`: added `iproute2` (busybox `ip` has no `-j`, `-batch` or `suppress_prefixlength`).
- A single `apply` that changes a gateway's IP while other devices hold the old one is a conflict (400); such
  changes must go through `/v1/reconcile` with all affected policies.
