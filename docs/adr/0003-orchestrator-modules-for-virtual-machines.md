# Orchestrator modules for virtual machines

The orchestrator handles **Virtual machines** with two modules:

- **The `libvirt` module** is the adapter.
  It alone uses the libvirt RPC client package and libvirt XML, and its contracts speak Rebroid's language: hosts, machines, networks, storage pools and volumes, never domains or XML.
- **The `virtual-machines` module** is the domain, and depends only on those contracts.

Since ADR-0010 the libvirt adapter itself is the package `@rebroid/libvirt-adapter`, because the orchestrator and the host **Agent** both run it.
The `libvirt` module keeps the host records, picks how each **Host** is reached and routes every call to its host.
The rule stays the same: the package's contracts are all the domain sees, and only the package uses the RPC client and XML.

Neither module imports device code (`android-apps`, `docker`, `device-runtime` and their helpers), and device code never imports them.
**Container workspaces** (ADR-0009) are a third domain with the same rules, in the `container-workspaces` module: it uses `docker` through its contracts and imports neither devices nor virtual machines.
Shared platform modules such as scheduled tasks and health don't import domain modules at all.
Each domain registers its actions and health checks through a small contribution port owned by the platform module.
Raw routes (`RAW_ROUTES`), the browser's live stream (`BROWSER_FEEDS`), the security audit (`SECURITY_AUDIT_CONTRIBUTIONS`) and the targets of workflows (`WORKFLOW_TARGETS`, ADR-0011) work the same way.
So do two lists that belong to a backend service instead of a platform module: networking owns `NETWORK_POLICY_TARGETS`, the machines whose traffic the firewall covers, and `docker` owns `MANAGED_RUNTIMES`, which tells whether the machine behind a container still exists.
`virtual-machines` may import `workflow-targets` like the other platform modules, only through its contracts and module file, and `workflow-targets` imports no kind of machine.
`pnpm boundaries` enforces these rules, so a change that breaks them fails a check instead of relying on review.

Three small pieces serve several domains and import none of them:

- **`console-sessions`** keeps the sessions of consoles and container screens: single use, limits, checks while open, revocation.
  It is plain code.
  Each domain makes its own instance and decides who may open what.
- **`stream-relay`** is the client of the process that opens connections in the host's network, for container workspaces, for the machines of the local host and for remote desktops (ADR-0012).
- **Capability data in `@rebroid/core/capabilities`.** Each capability has one file with its features, what turning them off stops, its audit checks and its services.
  The orchestrator and web derive their lists from it.
  What a module does stays in the module, and how the console shows it stays in web.

One concept is shared on purpose: the owner's open-machine limit.
A running VM, a running device and a running container workspace count against the same per-owner limit.
That count must be taken inside the transaction that admits a machine, so it lives in a small platform module, the open-machine ledger.
Each domain registers a counter there that runs in that transaction.
No domain reads another's tables.

## Considered Options

- **One virtualization module with backend-neutral ports, with Docker and libvirt behind the same interface.** Rejected by ADR-0002: every device invariant would have to go through the generic ports first.
- **The domain module calls the RPC client directly.** Less code at first.
  But libvirt types, error numbers and XML would leak into domain logic and its tests.
  Every libvirt quirk would become a domain change, and a second backend later would mean rewriting the domain.
- **Platform modules keep importing each domain, as scheduled tasks and health did before.** Every new domain would edit the hub, the hub would load VM code even with the feature off, and the hub would risk circular imports with the domains.
- **One registry of providers, where each kind hands over an object with everything it can do.** Not built.
  Each platform module already has a small list of its own, and one object for all of them would tie them together again.
- **A service for each capability.** They would share one SQLite database with one writer at a time, and the open-machine ledger, admission, sessions and automations rely on one process. nginx already sends streams straight to the orchestrator, so a split would gain no speed.
  If a measurement ever asks for one, the copying of stream bytes moves out first.
  (Added 2026-12-24.)
- **One database for web and the orchestrator.** It would put password hashes in the process that holds the engine socket.
  (Added 2026-12-24.)
- **Each domain counts the other's open machines.** Fewer moving parts, but it needs exactly the cross-domain table reads this ADR forbids.

## Consequences

These are done.
(Amended 2026-12-24.)

- Every scheduled-task action lives in the module that owns it.
  The action types kept their stored values.
- Health has contributions for optional backends (`HEALTH_CONTRIBUTIONS`).
  A contributed check that fails does not change the overall result that gates device pages.
- The open-machine count of devices goes through the ledger, inside the reservation transaction.
- `container-workspaces` registers through the same ports as the other domains, and only `app.module.ts` names it.
- A container says which kind of machine it belongs to with the label `com.rebroid.kind`.
  A missing label means an Android device, because devices made before have none.
