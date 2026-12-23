# Repository instructions

Rebroid runs and controls Android devices, virtual machines and Docker from one web console. [CONTRIBUTING.md](CONTRIBUTING.md) has the architecture, setup and checks; this file has the rules to keep while changing code. `GLOSSARY.md` defines the terms.

## Development and verification

- Prefix shell commands with `rtk` when it is installed. Use Node.js 26 and pnpm through Corepack.
- Iterate with focused checks: the tests and lint for the files you changed ([Checks](CONTRIBUTING.md#checks)). Before finishing, run the owning workspace's tests, or `pnpm check` from the root for cross-app changes. Report any relevant checks you could not run.
- After an API change, [regenerate the contracts](CONTRIBUTING.md#api-contracts). Use the root workspace and shared catalog for [dependency changes](CONTRIBUTING.md#dependencies).
- Every schema change in either app needs its own new migration, including changes to tables added since the last release. Never edit a committed migration, the initial schemas or a committed web migration step: dev and test databases may already have applied them. Committed old-release database fixtures must keep migrating. See [Database changes](CONTRIBUTING.md#database-changes).
- Keep TypeScript strict, validate untrusted values at boundaries, and avoid nested ternaries.

## Safety

- Ask before running anything that deletes state: the reset scripts with `--execute`, `docker compose down -v`, or removing volumes, containers, networks or images, or machines, disks, pools and snapshots on a libvirt host. The reset scripts act on every Rebroid resource the current engine can see, not only this checkout's.
- Do not start, stop or reconfigure a deployed Rebroid stack, the host firewall, the container engine, a libvirt host or a host agent unless asked. Use the [test stack](CONTRIBUTING.md#local-development) for container testing, and never on a host with an active deployment. `deploy/compose.test-libvirt.yaml` drives the machine's real libvirt.
- Never commit or print secrets, generated credentials, `.env` files, local databases or private APKs. Use test values in `.env.example` files.
- Create, edit, comment on or close GitHub issues and pull requests only when the user asks.

## Direction

Decisions are in `docs/adr/`. The [platform redesign](docs/research/platform-redesign.md) and [streaming plan](docs/research/streaming-and-capabilities.md) say what comes next; treat a step as planned until you find it in the code.

- Android, Docker and virtual machines are separate capabilities, enabled in any mix. Container workspaces are planned as another kind of machine, streamed with Selkies from a second origin (ADR-0009): a page from a container must never run on Rebroid's origin. Do not merge the kinds into one instance model (ADR-0002); extract shared code when two of them need it.
- The orchestrator stays one service.
- A [host agent](docs/adr/0010-host-agent.md) is the recommended way to reach another libvirt host. SSH stays, marked as not recommended, as another transport of the same adapter. New host features may need an agent.
- QEMU's VNC is the console and recovery path of a virtual machine, and RDP is planned as the better path ([ADR-0007](docs/adr/0007-vm-rdp-with-vnc-console.md)). SPICE is not used. Install nothing in a virtual machine's guest or a container workspace. Prefer maintained open source for streaming over writing our own.
- Workflows run on Android devices and virtual machines, by hand, on a schedule, by webhook, by shortcut or through the public API, and for administrators on Docker containers, by hand, on a schedule or by shortcut. Webhooks and API tokens never start one on a container. On a virtual machine they switch it, wait for its state, take and revert to snapshots, and use its screen, mouse, keyboard and clipboard over VNC. On a container they switch it, wait for its state and run commands. The AI agent works on Android only. A workflow declares its machine type and never one machine. More steps for virtual machines, and other kinds of machine, are planned ([plan](docs/research/workflows-any-machine.md), ADR-0011).
- Pages can move freely: old paths are not redirected.

## Code placement

### Packages

- Runtime integrations belong in the owning app. App code imports from the owning file. Generated API contracts are type-only.
- Requests, answers and live events of virtual machines and libvirt hosts are zod schemas in `@rebroid/core/virtual-machines`, used by both apps, not DTO classes. See [API contracts](CONTRIBUTING.md#api-contracts).
- Code shared by two apps lives in `@rebroid/core`, exposed through subpaths such as `@rebroid/core/android/<module>`. Each domain needs two runtime app consumers.
- Two kinds of code get their own package under `packages/` (see [Shared code](CONTRIBUTING.md#shared-code)):
  - A library for an external protocol, without Rebroid concepts and licensed to match its upstream. One consumer is enough.
  - An adapter that runs in two apps: `@rebroid/libvirt-adapter` and `@rebroid/agent-protocol`, without NestJS or the database.
- `scripts/check-package-boundaries.mjs` lists who may consume each package. A dependency that only one transport needs goes on its own subpath as an optional peer dependency. `ssh2` is one: only the orchestrator's `libvirt` module loads the `/ssh` subpaths, never the agent.

### Orchestrator

- Keep transport translation in controllers, persistence in repositories, and pure policy independent of either. Use the owning module's folder conventions and co-locate focused tests.
- Modules consume each other's contracts, facades or module exports, never each other's tables. Declare capability interfaces independently of their adapters and bind implementations to tokens.
- Android is `android-apps` and `apk`. Docker is `docker` and `docker-maintenance`. Virtual machines are `virtual-machines` → `libvirt` → `host-agents`, in that direction only. Device code and virtual machine code never import each other.
- Platform code does not name a machine kind. A module adds itself to the list the platform module owns: `RAW_ROUTES`, `BROWSER_FEEDS`, `HEALTH_CONTRIBUTIONS`, `SECURITY_AUDIT_CONTRIBUTIONS`, `SCHEDULED_TASK_ACTIONS`, `OPEN_MACHINE_LEDGER`, `NETWORK_POLICY_TARGETS` or `WORKFLOW_TARGETS`. Do not edit `main.ts` or the platform service for it.
- Docker callers use `docker/contracts` and `DockerModule`. Device code observes runtimes and runs guest commands through `device-runtime/contracts`. Automations use `ANDROID_APPS_AUTOMATION`. Only `@rebroid/libvirt-adapter` handles libvirt XML and RPC; everything else uses its contracts.

### Web

- `app/` holds routes, `features/<domain>` the UI, `server/` clients, reads and actions, and `shared/` code used across features. Features do not import each other. Browser/server DTOs live in `apps/web/src/shared/contracts`.
- Client modules may import a server-owned module to invoke a Server Action if its first directive is `'use server'`. Ordinary browser requests use the BFF. The edge sends only viewer media, the live event stream, terminals, virtual machine consoles, host agents, backup transfers and volume uploads past it. A new route like that also needs an entry in `deploy/edge/nginx.conf.template` and, for WebSockets, in `apps/web/src/lib/dev-edge-rewrites.cjs`.
- Register every page in `apps/web/src/shared/navigation/areas`, title it in `i18n/messages/en/shell.json` and export `pageMetadata('/its/path')`. The path is the breadcrumb trail. Build links with `pagePath`, `withQuery` and `withHash`. The registry does not guard access: the page checks the feature and permission on the server.
- The kinds of machine are in `shared/model/machines/machine-kinds.ts`. Ask `addableKinds` what an account may create instead of repeating the rule.
- All copy goes through next-intl. English is the typed source; add the Polish text with it.
- UI work follows [DESIGN.md](apps/web/DESIGN.md) and [PRODUCT.md](apps/web/PRODUCT.md).

## Runtime invariants

### Capabilities that are off or unreachable

- Gate new work on the owning feature's effective state, and ask before calling its backend. In web, use `readWhileOn` for a read and `requireFeature` for a page.
- A missing container engine makes Docker and Android unsupported. An engine that is there but silent keeps them supported and must not start a teardown. Shared pages still answer with what they have and name what is unavailable.
- Turning a feature off stops its work, never revocation or cleanup. Preserve its disable policy and permission checks.
- Nest's guards and the shared secret do not cover a raw route: its owner authorizes the request and checks its feature.

### Android devices

- Managed app list and detail reads use stored state. Reconcile Docker explicitly. Guard lifecycle claims, handoffs and writes by reservation and runtime identity. Drain admitted work before Stop or Remove. Preserve shared or untracked profile volumes during cleanup and all profiles during Recreate.
- The display sidecar owns scrcpy sources. A consumer disconnect releases its own transport. Changes to ADB or scrcpy startup, socket acquisition, retry or cleanup ordering require the [manual verification](apps/display-sidecar/README.md#protected-scrcpy-lifecycle).
- Keep APK publication, owner records and orphan deletion serialized by content hash. The managed GApps worker runs without root, secrets or the Docker socket. Hold its operation slot through cancellation and cleanup.

### Virtual machines and hosts

- libvirt is the source of truth (ADR-0004). Reads come from an in-memory snapshot per host, marked stale while the host is away; writes always go to libvirt. Store only Rebroid's own data, by host id and UUID, and change only the XML an edit touches.
- Never retry a change to a host automatically. When its answer is lost, say that it may have run.
- Trust an agent only about its own host: validate its results and join data of several hosts by host id, not by UUID alone. Change `PROTOCOL_VERSION` only as [CONTRIBUTING.md](CONTRIBUTING.md#virtual-machines) describes.
- Seal stored credentials with the orchestrator keyring and a context that names the record. Never regenerate the keyring while sealed values exist.

### Limits and access

- One open-machine limit per owner counts running devices, attached external devices and open virtual machines. Enforce it in the transaction that admits the machine, including workflow startup and external attachment. Authorize attachment, startup and profile changes separately. Bind external operations to the current verified attachment.
- Account changes commit pending viewer revocation with the access change. Verify the initiating session and capabilities again after minting a viewer grant or console session.
- Use `getCurrentUser()` for protected web operations. Only the protected routing shell and the forced password change and setup screens may use `getAuthenticatedUser()`. Keep secrets and raw upstream failures out of public results, client bundles and logs.

### Firewall

- Policy and egress route changes share the per-app policy gate. Guard startup before Docker starts for restricted devices and for devices routed through an egress gateway. Preserve protection until policy installation succeeds or the runtime is confirmed stopped or removed. A bulk replacement requires complete inventory.
- Stage changes before applying host rules, commit the forwarding jump and chains atomically, order the separate routing and IPv6 steps so that every partial state fails closed, and recover from the last committed rules after rollback failure.

### Workflows

- The declared machine type decides where a workflow runs. Upgrade a definition in an older format when it is read or sent, never in bulk, and keep reading every released format.
- Preserve the identity and ordering of workflow runs and events through cancellation, replay and restart. Reauthorize the account, commands and target before preparation. Bind mutating AI actions to fresh evidence. Raw AI shell access needs its own permission, stays on the read-only command allowlist and is refused in unattended runs.
- Reach containers from a workflow only through `DOCKER_WORKLOAD_CONTAINERS`, which refuses Rebroid's own at the turn of each change. Only administrators may use them, and that is not a permission a group can grant.

## Documentation

- `README.md` and `docs/` are for people running Rebroid: setup, configuration, usage and troubleshooting. Keep them short and free of implementation details. Update the relevant [guide](README.md#documentation) when setup, configuration or an operator procedure changes.
- Architecture and development detail belongs in `CONTRIBUTING.md` or the owning app's `README.md`. Record a decision that is hard to reverse in `docs/adr/`.
- Keep research, proposals and review notes in `docs/research/`.
- When a change makes a rule here, in `CONTRIBUTING.md` or in `DESIGN.md` untrue, update it in the same change.

## Agent skills

- **Issue tracker:** agent issues and specs are markdown files under `docs/research/issues/`. See `docs/agents/issue-tracker.md`.
- **Statuses:** a plain `Status:` line holds one of the five triage roles, or `claimed` or `resolved`. See `docs/agents/triage-labels.md`.
- **Domain docs:** read `GLOSSARY.md` and the decisions in `docs/adr/` that touch your area before exploring. See `docs/agents/domain.md`.
