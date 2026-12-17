# 12 Operator guide and contributing docs

Status: resolved
Type: task
Blocked by: 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11

Spec: ../spec.md (Docs, stories 58-59).

## What to build

- `docs/egress-gateways.md` operator guide (what it is, host requirements, pointing a gateway at a VPN
  container such as gluetun, states and troubleshooting, HTTP proxies via ReDroid boot args), linked from
  the README documentation index and the firewall/network docs. Short, no implementation detail.
- CONTRIBUTING.md architecture: egress module, adapter image, firewall agent routing, manual checklist link.

## Acceptance criteria

- [ ] Guides updated; `pnpm format:check` passes.

Note (after wave 4): read every ticket's `## Answer` and the spec `## Comments` (lab changes: no rp_filter
change, unsupported on Docker's nftables backend, xt_TCPMSS needed, local addresses wording). Existing docs
already touched: docs/configuration.md (EGRESS_ADAPTER_IMAGE, EGRESS_EXIT_IP_URL), docs/operations.md
(restore bullet), docs/user-guide.md (definition export paragraph), CONTRIBUTING.md (apps table row).

## Answer

Branch `worktree-agent-ad28a4a31373296b8`, commit `6d5ac219` (on e09b34ff; integration branch had not moved).

- New `docs/egress-gateways.md`: what a gateway does and doesn't cover (Rebroid services and "local addresses on
  networks this server is attached to" stay direct; private addresses reached only via the default route go through
  the gateway; no IPv6), host requirements (firewall agent + both features, rootful Docker with its iptables backend or
  Podman/Netavark, not rootless/Docker Desktop/Docker's nftables backend, `xt_TCPMSS`), a minimal gluetun service,
  adding/testing/deleting a gateway, routing a device (permissions, create form, workflows step), states table,
  troubleshooting (router log fields `forwarding`/`route`/`replyRoute`/`rules`, DNS, systemd-networkd
  `ManageForeignRoutingPolicyRules`, refused feature disable) and HTTP proxies via `androidboot.redroid_net_proxy_*`
  (names checked against the ReDroid README). No rp_filter step (lab change 1).
- Linked from the README documentation index and Features table, `docs/deployment.md` (host requirements and the
  "without firewall-agent" bullet), `docs/user-guide.md` (Outbound network access: Internet route paragraph) and
  `docs/operations.md` (troubleshooting subsection).
- CONTRIBUTING.md: architecture diagram gains the adapter, new `### Egress gateways` section (orchestrator module,
  Docker contracts and pinned networks, network policy, agent routing/reconcile order/drift check/nftables limit,
  adapter, automation restore records, web), manual checklist link in Checks, `test:backend-services` mentions the
  adapter script. `apps/egress-adapter/README.md` links to the guide and the CONTRIBUTING section.
- Fixed drift found while verifying: user guide said **Save network access** (button is **Save changes**) and
  **Device settings → Firewall** (now **Networking → Firewall**).
- Checks: `pnpm format:check` passes (it doesn't cover root Markdown, so the changed files were also checked with
  prettier directly).
