# Virtual machines are a domain beside devices

**Virtual machines** get their own module, API and pages next to **Devices**.
They are not a generalisation of **Managed devices** into one "instance" model.
The Docker-based device code (lifecycle, reservations, profiles, network policy, viewer, automations, backups) carries many runtime invariants and works today; forcing VMs into it would mean a broad refactor with no user-visible gain and a lowest-common-denominator model for both.
The two domains share the platform: sign-in, users and permissions, activity, scheduled tasks, settings and the viewer edge.

Android can still move behind a VM boundary without merging the domains.
A Linux VM that runs ReDroid is a **Virtual machine**, and Rebroid reaches its Android as an **External device** over TCP, which Rebroid already supports.
Making it a **Managed device** whose **Runtime** is a VM is a later, separate decision.

## Considered Options

- **One instance model with backend and guest adapters.** Cleanest on paper, but every Android-specific invariant would have to be re-expressed through generic ports before any VM work could start.

## Consequences

- Shared concepts are extracted only when both domains need them (for example a screen source for the viewer, or a shared state badge), never in advance.
- Workflows run on several kinds of machine (ADR-0011).
  The workflow engine and what a step needs from its target, such as a screen or input, are shared.
  The machine models stay separate.
  (Added 2026-12-22, amended 2026-12-24.)
- Navigation, health and settings show both **Backends**.
  Device pages change only where a shared component changes.
