# 13 Firewall agent and adapter changes from the namespace lab

Status: resolved
Type: task
Blocked by: 01, 02, 03

Spec: ../spec.md `## Comments` (2026-12-13). Design: ../design-notes.md "Changes after the namespace lab".
Lab details: 01-real-routing-spike.md `## Comments`.

## What to build

- Firewall agent (+ core if needed): drop the rp_filter step; missing egress bridge -> unreachable-only
  table for that gateway, no commit failure; `/v1/health` `egressRouting`; periodic routing drift restore.
- Adapter: reply-route ip rule + health field, related-ICMP OUTPUT accept, MSS clamp; tests updated.
- README `## Image` text kept accurate.

## Acceptance criteria

- [ ] Agent tests cover each change through the HTTP server/policy commands with the fake runner.
- [ ] `pnpm test:egress-adapter` covers the adapter changes.
- [ ] Firewall-agent, core checks and `pnpm test:compose` pass.

## Answer

Branch `worktree-agent-a50b1b819ec195a96`, commit `1dc187a0` (based on 539e7257; integration branch had not moved).

**Firewall agent** (`apps/firewall-agent/src`; core unchanged)
- rp_filter: no read or write at all (`loosenRpFilter` and the `sysctl -w` change tracking removed). Tests' fake host now
  fails any `sysctl` call like a read-only `/proc/sys`.
- Missing egress bridge: `EgressRouting` reads `ip -j link show` when a policy is routed. A table whose egress bridge
  doesn't exist gets only `unreachable default metric 4278198272` (the device's two ip rules, `RB_EG_` chain, accepts,
  INPUT/IPv6 drops are installed as usual); a `console.warn` names the bridge; the commit succeeds. Other gateways
  are unaffected. Once the bridge is back, a re-apply/reconcile or the periodic check installs the route via the gateway.
- `/v1/health` body: `{ ok, status, adapter, message, egressRouting: { supported: boolean, reason: string | null } }`.
  iptables adapters: supported when `ip -j -4 rule show` works (else reason "The firewall agent can't manage policy
  routing (iproute2 is missing)."). nftables adapter: unsupported when `nft list tables` shows `table ip docker-bridges`
  or `table ip6 docker-bridges` (Docker's nftables backend), reason "Docker's nftables firewall backend isolates networks
  from each other. Egress gateways need Docker's iptables backend or Podman."; otherwise as iptables. When startup
  recovery hasn't succeeded: `{ supported: false, reason: <the startup error message> }`. Probed at restore and on
  every routing check (cached in `FirewallPolicyCommands.egressRouting`), not per health request.
- Drift: `keepRoutingInPlace(recovery, { intervalMs = 30_000, onRestored, onFailure, schedule })` in
  `policy-commands.ts`, started from `index.ts`. Each tick calls `FirewallPolicyCommands.checkRouting()`: refresh the
  support probe, run pending recovery if any, compare owned rules (priority 15200..15299) and owned tables
  (52000..52999) with the committed policies exactly (set equality, missing bridges accounted for), and on drift run a
  full `adapter.reconcile(committed)` (same fail-closed order). A partial failure marks recovery pending (health 503
  until restored); other failures are logged and retried next tick.
- `FirewallAdapter` gained `egressRoutingSupport()` and `routingInPlace(policies)`; test fakes updated.

**Egress adapter** (`apps/egress-adapter/egress-adapter`)
- Reply rule `ip rule add to <EGRESS_SUBNET> lookup main priority 100`, checked against `ip -4 rule show` each pass
  and re-added when missing; failure to add makes `rules: false`.
- Filter chain `REBROID_EGRESS_OUT` jumped from `OUTPUT` 1: `-o <egress> -p icmp -m conntrack --ctstate RELATED -j ACCEPT`.
- Mangle chain `REBROID_EGRESS_MSS` jumped from mangle `FORWARD` 1:
  `-i <egress> -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu` and, when the tunnel is known,
  `-o <egress> -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss <tunnel MTU - 40>` (MTU from
  `/sys/class/net/<tunnel>/mtu`; clamp-to-pmtu on the SYN-ACK would use the egress MTU). The chain is rebuilt when the MTU
  changes. The route check now runs before the rules so the tunnel is known.
- `status.json` = `{"rules","route","replyRoute","forwarding","checkedAt"}`; `replyRoute` is true when
  `ip route get <EGRESS_HOST_IP> from 1.1.1.1 iif <tunnel if>` leaves through the egress interface (false when the route
  isn't `tunnel`). `health` and `reconcile` require it.
- README `## Image` and the Path MTU checklist row updated. Image version label left at `"1"` (unreleased; the
  orchestrator's expected label is `"1"`).

Checks: firewall-agent lint/typecheck/test (40 pass)/format:check, core typecheck/test (41 pass), `pnpm test:compose`,
`pnpm test:egress-adapter` (sh and dash), root `pnpm format:check`.
