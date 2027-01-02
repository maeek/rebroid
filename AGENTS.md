# Repository instructions

Rebroid runs and controls Android devices, virtual machines, container workspaces and Docker from one web console.
[CONTRIBUTING.md](CONTRIBUTING.md) has the architecture, setup and checks; this file has the rules to keep while changing code.
`GLOSSARY.md` defines the terms.

## Development and verification

- Prefix shell commands with `rtk` when it is installed.
  Use Node.js 26 and pnpm through Corepack.
- Iterate with focused checks: the tests and lint for the files you changed ([Checks](CONTRIBUTING.md#checks)).
  Before finishing, run the owning workspace's tests, or `pnpm check` from the root for cross-app changes.
  Add a test only when no other notices the defect it is about ([When to add a test](CONTRIBUTING.md#when-to-add-a-test)).
  Report any relevant checks you could not run.
- After a change to the display sidecar's API, [regenerate its contract](CONTRIBUTING.md#api-contracts).
  Change [dependencies](CONTRIBUTING.md#dependencies) in the root workspace and shared catalog.
- Every schema change in either app needs its own new migration, including changes to tables added since the last release.
  Never edit a committed migration, the initial schemas or a committed web migration step: dev and test databases may already have applied them.
  Committed old-release database fixtures must keep migrating.
  See [Database changes](CONTRIBUTING.md#database-changes).
- Keep TypeScript strict, validate untrusted values at boundaries, and avoid nested ternaries.

## Safety

- Ask before running anything that deletes state: the reset scripts with `--execute`, `docker compose down -v`, or removing volumes, containers, networks or images, or machines, disks, pools and snapshots on a libvirt host.
  The reset scripts act on every Rebroid resource the current engine can see, not only this checkout's.
- Do not start, stop or reconfigure a deployed Rebroid stack, the host firewall, the container engine, a libvirt host or a host agent unless asked.
  Test containers with the [test stack](CONTRIBUTING.md#local-development), never on a host with an active deployment.
  `deploy/compose.test-libvirt.yaml` drives the machine's real libvirt.
- Never commit or print secrets, generated credentials, `.env` files, local databases or private APKs.
  Use test values in `.env.example` files.
- Create, edit, comment on or close GitHub issues and pull requests only when the user asks.

## Direction

Decisions are in `docs/adr/`.
The repository keeps no roadmap: ask the user what comes next, and treat something an ADR calls planned as not built until you find it in the code.

- Android, Docker, virtual machines and container workspaces are separate capabilities, enabled in any mix.
  Do not merge the kinds of machine into one instance model (ADR-0002); extract shared code when two of them need it.
- The orchestrator stays one service.
- A [host agent](docs/adr/0010-host-agent.md) is the recommended way to reach another host's libvirt, and the only way to its Docker engine.
  SSH stays for libvirt, marked as not recommended, as another transport of the same adapter.
  New host features may need an agent.
- QEMU's VNC is the console and recovery path of a virtual machine, and RDP is the better path where the guest offers it ([ADR-0007](docs/adr/0007-vm-rdp-with-vnc-console.md)).
  SPICE is not used.
  Install nothing in a virtual machine's guest or a container workspace.
  Guest tools are a disc that an administrator approved and a person inserts and runs; Rebroid only puts it in the drive, and everyone who can see the machine may.
  Prefer maintained open source for streaming over writing our own.
- Workflows run on Android devices, virtual machines, container workspaces and, for administrators, Docker containers, or on no machine.
  Webhooks never start one on a Docker container, and API tokens only while an administrator allows it, on **API access**; an assistant needs the rule for it under **MCP → Limit for all** and on its own page.
  On a virtual machine they use its screen over VNC, and on a container workspace through the relay.
  The AI agent works on Android only.
  A workflow declares its machine type and never the machine it runs on.
  Its block `machines` may name others, and each gets a run of its own.
  See ADR-0011 and ADR-0016.
- An outside AI assistant uses the same steps over MCP (`server/mcp` in web), for the account that connected it and never with more rights.
  Its token opens only the MCP server and has no scopes: what it may do is set on its own page, within the limit for all ([ADR-0017](docs/adr/0017-assistants-have-their-own-access.md)).
  A step that can lose data is marked `losesData` in its command and runs there only through `act_irreversibly`.
  See ADR-0013.
- An assistant manages Rebroid through the operations of the public API, within the rules that an administrator and its owner set (ADR-0015).
  Every operation there names its rule, and one that can lose data is marked and runs only through `manage_irreversibly`.
  Nothing is left out because it is risky: give it a rule of its own instead.
  What could lift an assistant's limits stays with the browser session and uses `requireAdmin`, never `requireActingAdmin`.
- Pages can move freely: old paths are not redirected.

## Code placement

### Packages

- Runtime integrations belong in the owning app.
  App code imports from the owning file.
  The generated display sidecar contract is type-only.
- Requests, answers and live events are zod schemas in `@rebroid/core/contracts`, used by both apps, not DTO classes; those of virtual machines and libvirt hosts are in `@rebroid/core/virtual-machines`.
  See [API contracts](CONTRIBUTING.md#api-contracts).
- The features, audit checks and services of a capability are data in `@rebroid/core/capabilities`.
  [Adding a capability](CONTRIBUTING.md#adding-a-capability) lists every place.
- Code shared by two apps lives in `@rebroid/core`, exposed through subpaths such as `@rebroid/core/android/<module>`.
  Each domain needs two runtime app consumers.
- Two kinds of code get their own package under `packages/` (see [Shared code](CONTRIBUTING.md#shared-code)):
  - A library for an external protocol, without Rebroid concepts and licensed to match its upstream.
    One consumer is enough.
  - An adapter that runs in two apps: `@rebroid/libvirt-adapter`, `@rebroid/engine-adapter` and `@rebroid/agent-protocol`, without NestJS or the database.
- `scripts/check-package-boundaries.mjs` lists who may consume each package.
  A dependency that only one transport needs goes on its own subpath as an optional peer dependency.
  `ssh2` is one: only the orchestrator's `libvirt` module loads the `/ssh` subpaths, and only `console-sessions/ssh` loads `ssh2` itself.

### Orchestrator

- Keep transport translation in controllers, persistence in repositories, and pure policy independent of either.
  Follow the owning module's folders and co-locate focused tests.
- Modules consume each other's contracts, facades or module exports, never each other's tables.
  Declare capability interfaces independently of their adapters and bind implementations to tokens.
- Android is `android-apps` and `apk`.
  Docker is `docker` and `docker-maintenance`.
  Virtual machines are `virtual-machines` → `libvirt`.
  Container workspaces are `container-workspaces`.
  Remote desktops are `remote-desktops`, and those linked to a virtual machine are in `virtual-machines`.
  The kinds of machine never import each other.
  `docker`, `libvirt`, `host-metrics` and `remote-desktops` use `host-agents/contracts`; `host-agents` imports none of them.
  `docker-maintenance` and `virtual-machines` take their resource history from `host-metrics/contracts`; `host-metrics` imports no kind.
- `zones` says which accounts may run machines on which hosts ([ADR-0018](docs/adr/0018-zones-say-who-runs-machines-where.md)) and imports no kind.
  Ask `ZONES` before every create and start on behalf of an account, and never before an open, a stop or a delete.
  Such a route takes the groups of the account from web.
- The sign-ins that accounts save for remote desktops are `saved-sign-ins`.
  `remote-desktops` and `virtual-machines` use them through its contract.
- Consoles and container screens share the bookkeeping of sessions in `console-sessions`, which also holds the VNC, RDP and SSH protocol code and imports only `common`.
  Docker terminals use its monitor, which decides when a session may go on, and never a copy of it.
  Container screens, guests on Rebroid's own host and typed addresses that connect from it go through `stream-relay`, never through a connection of the orchestrator's own.
  Neither module imports a kind.
- Platform code does not name a machine kind.
  A module adds itself to the list the platform module owns: `RAW_ROUTES`, `BROWSER_FEEDS`, `HEALTH_CONTRIBUTIONS`, `SECURITY_AUDIT_CONTRIBUTIONS`, `SCHEDULED_TASK_ACTIONS`, `ALERT_SOURCES`, `OPEN_MACHINE_LEDGER`, `NETWORK_POLICY_TARGETS`, `MANAGED_RUNTIMES`, `SETUP_STATE`, `RESTORE_MACHINES`, `MACHINE_DEFINITIONS` or `WORKFLOW_TARGETS`.
  Do not edit `main.ts` or the platform service for it.
- Docker callers use `docker/contracts` and `DockerModule`.
  Kinds other than Android create their containers, networks and volumes through `MANAGED_CONTAINERS`.
  Device code observes runtimes and runs guest commands through `device-runtime/contracts`.
  Automations use `ANDROID_APPS_AUTOMATION`.
  Only `@rebroid/libvirt-adapter` handles libvirt XML and RPC, and only `docker` and `@rebroid/engine-adapter` load dockerode.

### Web

- `app/` holds routes, `features/<domain>` the UI, `server/` clients, reads and actions, and `shared/` code used across features.
  Features do not import each other.
  Browser/server DTOs live in `apps/web/src/shared/contracts`.
- Client modules may import a server-owned module to invoke a Server Action if its first directive is `'use server'`.
  Ordinary browser requests use the BFF.
  The edge serves the console's built files (`/_next/static/`) itself.
  It sends only viewer media, the live event stream, terminals, virtual machine consoles, remote desktops, host agents, backup transfers, volume uploads and container screens past it.
  A new one also needs an entry in `deploy/edge/nginx.conf.template` and, for WebSockets, in `apps/web/src/lib/dev-edge-rewrites.cjs`.
- Register every page in `apps/web/src/shared/navigation/areas`, title it in `i18n/messages/en/shell.json` and export `pageMetadata('/its/path')`.
  The path is the breadcrumb trail: a section of a page is a path segment, and query parameters are only for filters and one-off actions.
  Build links with `pagePath`, `withQuery` and `withHash`.
  A group of the sidebar links to its `index` page: an overview, or a page with `sections: true` that lists the others by their text in `navigation.descriptions`.
  The registry does not guard access: the page checks the feature and permission on the server.
- `shared/capabilities` says how the console shows each capability of core.
  The kinds of machine are in `shared/model/machines/machine-kinds.ts`.
  Ask `addableKinds` what an account may create.
- Link to a guide with `DocsLink` or `docsHref` (`shared/model/docs-links.ts`), never with a typed address.
- All copy goes through next-intl.
  English is the typed source; add the Polish and Simplified Chinese text with it.
- UI work follows [DESIGN.md](apps/web/DESIGN.md) and [PRODUCT.md](apps/web/PRODUCT.md).

## Runtime invariants

### Capabilities that are off or unreachable

- Gate new work on the owning feature's effective state, and ask before calling its backend.
  In web, use `readWhileOn` for a read and `requireFeature` for a page.
- A missing container engine makes Android and image builds unsupported, and Docker and container workspaces too unless an enabled agent serves them.
  An engine that is there but silent keeps them supported and must not start a teardown.
  Shared pages still answer with what they have and name what is unavailable.
- Turning a feature off stops its work, never revocation or cleanup.
  Preserve its disable policy and permission checks.
- Nest's guards and the shared secret do not cover a raw route: its owner authorizes the request and checks its feature.

### Docker

- `com.rebroid.kind` names the kind of machine a container belongs to.
  A missing label means `android`, and no engine filter uses it.
- Android, orphans and image builds are on Rebroid's own host only.
  Docker and container workspaces can be on without an engine there, so ask `LOCAL_ENGINE.isInstalled()` before you use it.
- An API token never changes what is Rebroid's own.
  A route that changes a Docker resource takes its host from `DockerHostResourcesService.changes(hostId, byApiToken)`, and a request that does not say it comes from the console counts as one of a token.
- An agent serves named engine operations and never proxies the Docker socket.
  The patterns for ids in `packages/engine-adapter/src/operations/args.ts` are a security boundary.

### Container workspaces

- A page from a container must never run on Rebroid's origin (ADR-0009).
  Screens are below `/w/` on the console's address, with fixed routes in `deploy/edge/nginx.conf.template`.
  Every one of them includes `stream-headers.conf`, whose `sandbox` is what separates them.
  Never add `allow-same-origin` there or to the frame in `shared/ui/stream-frame`.
  Nothing below `/w/` reads a cookie.
- Change the Selkies version in `deploy/app/Dockerfile` and `workspace-images.ts` together.
- A workspace that needs the firewall stops when it is turned off, and never because the firewall agent is silent.
  Its template and the deployment decide whether it needs it.
  On the host of an agent it always does, and the firewall there is that of the agent: the firewall feature is about Rebroid's own host.
- An agent checks a container against what a workspace may be before it creates one (`packages/core/src/container-workspaces`), and that check is a security boundary.
  Never give an operation of it an image option, a mount or a capability as free input.
- Every start goes through `WorkspacePlacement`, and every step after it asks the host in the row, also for a workspace whose agent is away or gone.
- A user starts a workspace from a template and chooses nothing but to leave out the saved files, and, with a permission of its own, when an unused one stops.
  What a template sets never reaches an account that is not an administrator.
- An added image registry is read only when an administrator adds or updates it, never on a schedule or at a start.
  Its images are looked into like an administrator's own, and nothing in its file gives a container a right.

### Android devices

- Managed app list and detail reads use stored state.
  Reconcile Docker explicitly.
  Guard lifecycle claims, handoffs and writes by reservation and runtime identity.
  Drain admitted work before Stop or Remove.
  Preserve shared or untracked profile volumes during cleanup and all profiles during Recreate.
- The display sidecar owns scrcpy sources.
  A consumer disconnect releases its own transport.
  Changes to ADB or scrcpy startup, socket acquisition, retry or cleanup ordering require the [manual verification](apps/display-sidecar/README.md#protected-scrcpy-lifecycle).
- The configured size of a device never changes because of a viewer.
  Fitting a display to a window is an override that `DisplaySizeService` of the sidecar owns and takes back, and a workflow run suspends it.
  Never resize the screen of an external device.
- Keep APK publication, owner records and orphan deletion serialized by content hash.
  The managed GApps worker runs without root, secrets or the Docker socket.
  Hold its operation slot through cancellation and cleanup.

### Virtual machines and hosts

- libvirt is the source of truth (ADR-0004).
  Reads come from an in-memory snapshot per host, marked stale while the host is away; writes always go to libvirt.
  Store only Rebroid's own data, by host id and UUID, and change only the XML an edit touches.
- Never retry a change to a host automatically.
  When its answer is lost, say that it may have run.
- Trust an agent only about its own host: validate its results and join machines and Docker rows of several hosts by host id, never by their own id alone.
  Change `PROTOCOL_VERSION` only as [CONTRIBUTING.md](CONTRIBUTING.md#virtual-machines) describes.
- Seal stored credentials with the orchestrator keyring and a context that names the record, in a column named `sealed*`.
  Never regenerate the keyring while sealed values exist.

### Remote desktops

- A user may enter any address (ADR-0012), so the refusals of the relay and the agents are the boundary.
  Both use `@rebroid/core/relay`: never write them twice.
  Resolve and check a name where the connection starts, for each connection.
  Tell the browser why there is no connection, but never the address that a name led to.
- Rebroid's own server is refused, except for SSH at the one port that an administrator allows (`serverSshPort`).
  Never widen that to VNC, RDP, loopback or the networks of containers.
- A typed address goes out from Rebroid's own host, or for a standalone one from the agent it was saved with, where an administrator turned that on.
  The agent is part of the address: never try one from another host.
  Ask `ZONES` for every new connection, not only when it is saved.
  For a guest, an agent or an SSH host connects only to an address it found for that guest.
- What a person types to sign in travels on the session's WebSocket and is never stored, logged or sent through web.
  A sign-in that they save goes through web to the orchestrator once and is sealed there.
  Only its owner uses it, and only at the address and for the SSH command it was chosen for.
  No answer holds it, except the owner's own RDP session, because the browser signs in to RDP.
  A changed certificate or host key opens nothing until a person trusts it.
- Files are reached only through an open session of the account that asks: that of a terminal, or one that it opened for the files alone.
  The drive of an RDP session is a folder in the browser's page, and never passes through Rebroid.

### Limits and access

- One open-machine limit per owner counts running devices, attached external devices, open virtual machines and running container workspaces.
  Enforce it in the transaction that admits the machine, including workflow startup and external attachment.
  Authorize attachment, startup and profile changes separately.
  Bind external operations to the current verified attachment.
- Account changes commit pending viewer revocation with the access change.
  Verify the initiating session and capabilities again after minting a viewer grant, console session or stream ticket.
- Use `getCurrentUser()` for protected web operations.
  Only the protected routing shell and the forced password change and setup screens may use `getAuthenticatedUser()`.
  Keep secrets and raw upstream failures out of public results, client bundles and logs.

### Firewall

- Policy and egress route changes share the per-app policy gate.
  Guard startup before Docker starts for restricted devices and for devices routed through an egress gateway.
  Preserve protection until policy installation succeeds or the runtime is confirmed stopped or removed.
  A reconcile carries the complete inventory, with the targets of every kind.
  A target that may run without the firewall says so (`runsWithoutFirewall`).
- Stage changes before applying host rules, commit the forwarding jump and chains atomically, order the separate routing and IPv6 steps so that every partial state fails closed, and recover from the last committed rules after rollback failure.

### Workflows

- The declared machine type decides where a workflow runs, and a workflow without one runs on no machine.
- Web does the management steps (`rebroid.*`), which are the actions of the public API, as the account of the workflow.
  Never do one in the orchestrator, send one twice or repeat one whose answer was lost.
  Their fields take objects as references, never as text.
- Schedules and webhooks have limits that administrators set (`run-rules.ts`).
  A webhook never does what takes an administrator, changes no workflow or trigger, and starts no other workflow, whatever its limits say.
- A child run goes through the admission of every run and has no more rights than its parent.
- While the format is v3, give no new key a behaviour: v1.0.0 drops unknown keys without a word.
  A new type of step or block is refused there.
  Upgrade a definition in an older format when it is read or sent, never in bulk, and keep reading every released format.
- Preserve the identity and ordering of workflow runs and events through cancellation, replay and restart.
  Reauthorize the account, commands and target before preparation.
  Bind mutating AI actions to fresh evidence.
  Raw AI shell access needs its own permission, stays on the read-only command allowlist and is refused in unattended runs.
  Shell steps of an assistant follow the limit for all and its own access (`assertShellRules`), also inside a workflow that it starts.
- Reach containers from a workflow only through `DOCKER_WORKLOAD_CONTAINERS`, by host, which refuses Rebroid's own at the turn of each change; an agent refuses for its host itself.
  Only administrators may use them, and that is not a permission a group can grant.

## Documentation

- `README.md` and `docs/` are for people running Rebroid: setup, configuration, usage and troubleshooting.
  Keep them short and free of implementation details.
  Update the relevant [guide](README.md#documentation) when setup, configuration or an operator procedure changes.
- Architecture and development detail belongs in `CONTRIBUTING.md` or the owning app's `README.md`.
  Record a decision that is hard to reverse in `docs/adr/`.
- Keep research, proposals and review notes in `docs/research/` only while the work is open.
  When it is built or dropped, move lasting facts to `CONTRIBUTING.md` or an ADR and delete the file.
  Nothing else links to a research file.
- `README.md` holds two Compose files: the quick start and the agent of another server.
  Comments in them turn options on.
  `pnpm test:compose` checks both, with and without the options, against `deploy/compose.yaml`; change them together.
  It checks the parts that the console shows for `compose.override.yaml` too, which are in `apps/web/src/shared/model/deployment/compose-parts.ts`.
- Write one sentence per line in Markdown, so that a search or a diff shows only the sentence it is about.
  `pnpm docs:format` does it.
  `CHANGELOG.md` keeps each entry on one line, because GitHub shows its line breaks in a release.
- When a change makes a rule here, in `CONTRIBUTING.md` or in `DESIGN.md` untrue, update it in the same change.

## Agent skills

- **Issue tracker:** agent issues and specs are markdown files under `docs/research/issues/`.
  See `docs/agents/issue-tracker.md`.
- **Statuses:** a plain `Status:` line holds one of the five triage roles, or `claimed` or `resolved`.
  See `docs/agents/triage-labels.md`.
- **Domain docs:** read `GLOSSARY.md` and the decisions in `docs/adr/` that touch your area before exploring.
  See `docs/agents/domain.md`.
