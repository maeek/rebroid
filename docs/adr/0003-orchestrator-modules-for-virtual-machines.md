# Orchestrator modules for virtual machines

The orchestrator handles **Virtual machines** with two modules:
- **The `libvirt` module** is the adapter. It alone uses the libvirt RPC client package and libvirt XML, and its contracts speak Rebroid's language: hosts, machines, networks, storage pools and volumes, never domains or XML.
- **The `virtual-machines` module** is the domain, and depends only on those contracts.

Since ADR-0010 the adapter itself is the package `@rebroid/libvirt-adapter`, because the orchestrator and the host **Agent** both run it. The `libvirt` module keeps the host records, picks how each **Host** is reached and routes every call to its host. The rule stays the same: the package's contracts are all the domain sees, and only the package uses the RPC client and XML.

Neither module imports device code (`android-apps`, `docker`, `device-runtime` and their helpers), and device code never imports them. Shared platform modules such as scheduled tasks and health don't import domain modules at all. Each domain registers its actions and health checks through a small contribution port owned by the platform module. Raw routes (`RAW_ROUTES`), the browser's live stream (`BROWSER_FEEDS`), the security audit (`SECURITY_AUDIT_CONTRIBUTIONS`) and the targets of workflows (`WORKFLOW_TARGETS`, ADR-0011) work the same way. `virtual-machines` may import `workflow-targets` like the other platform modules, only through its contracts and module file, and `workflow-targets` imports no kind of machine. `pnpm boundaries` enforces these rules, so a change that breaks them fails a check instead of relying on review.

One concept is shared on purpose: the owner's open-machine limit. A running VM and a running device count against the same per-owner limit. That count must be taken inside the transaction that admits a machine, so it lives in a small platform module, the open-machine ledger. Each domain registers a counter there that runs in that transaction. Neither domain reads the other's tables.

## Considered Options

- **One virtualization module with backend-neutral ports, with Docker and libvirt behind the same interface.** Rejected by ADR-0002: every device invariant would have to go through the generic ports first.
- **The domain module calls the RPC client directly.** Less code at first. But libvirt types, error numbers and XML would leak into domain logic and its tests. Every libvirt quirk would become a domain change, and a second backend later would mean rewriting the domain.
- **Platform modules keep importing each domain, as scheduled tasks and health did before.** Every new domain would edit the hub, the hub would load VM code even with the feature off, and the hub would risk circular imports with the domains.
- **Each domain counts the other's open machines.** Fewer moving parts, but it needs exactly the cross-domain table reads this ADR forbids.

## Consequences

These are done. (Amended 2026-12-22.)

- Every scheduled-task action lives in the module that owns it. The action types kept their stored values.
- Health has contributions for optional backends (`HEALTH_CONTRIBUTIONS`). A contributed check that fails does not change the overall result that gates device pages.
- The open-machine count of devices goes through the ledger, inside the reservation transaction.

Planned: a `container-workspaces` module (ADR-0009) follows the same rules and registers through the same ports.
