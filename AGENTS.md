# Repository instructions

## Development and verification

- Prefix shell commands with `rtk` when it is installed. Use Node.js 26 and pnpm through Corepack.
- Iterate with focused checks: the tests and lint for the files you changed ([Checks](CONTRIBUTING.md#checks)). Before finishing, run the owning workspace's tests, or `pnpm check` from the root for cross-app changes. Report any relevant checks you could not run.
- Follow [Contributing](CONTRIBUTING.md) for architecture, local setup, API contract generation and dependency updates. Use the root workspace and shared catalog for dependency changes.
- Every schema change in either app needs its own new migration, including changes to tables added since the last release. Never edit a committed migration, the initial schemas or a committed web migration step: dev and test databases may already have applied them. Committed old-release database fixtures must keep migrating. See [Database changes](CONTRIBUTING.md#database-changes).

## Safety

- Ask before running anything that deletes state: the reset scripts with `--execute`, `docker compose down -v`, or removing volumes, containers, networks or images. The reset scripts act on every Rebroid resource the current engine can see, not only this checkout's.
- Do not start, stop or reconfigure a deployed Rebroid stack, the host firewall or the container engine unless asked. Use the [test stack](CONTRIBUTING.md#local-development) for container testing, and never on a host with an active deployment.
- Never commit or print secrets, generated credentials, `.env` files, local databases or private APKs. Use test values in `.env.example` files.
- Create, edit, comment on or close GitHub issues and pull requests only when the user asks.

## Code placement

- Runtime integrations belong in the owning app. Shared code lives in `@rebroid/core` and is exposed through explicit subpaths such as `@rebroid/core/android/<module>`; each domain needs two runtime app consumers. A library that implements an external protocol and contains no Rebroid concepts gets its own package under `packages/`, licensed to match its upstream, and needs only one consumer; the owning app adapts it to Rebroid. An adapter that runs in two apps is a package too: `@rebroid/libvirt-adapter` and `@rebroid/agent-protocol` serve the orchestrator and the host agent, and neither may use NestJS or the database. Keep such a package publishable: `pnpm libvirt-rpc:check` must pass, and a dependency that only one transport needs goes on its own subpath as an optional peer dependency (see [Shared code](CONTRIBUTING.md#shared-code)). `@rebroid/libvirt-rpc/ssh` and `@rebroid/libvirt-adapter/ssh` hold everything about SSH; only the orchestrator's `libvirt` module loads them, never the agent. Generated API contracts are type-only. App code imports from the owning file.
- Keep transport translation in controllers, persistence in repositories, and pure policy independent of either. Use the owning module's folder conventions and co-locate focused tests.
- Orchestrator modules consume each other's contracts, facades or module exports. Declare capability interfaces independently of their adapters and bind implementations to tokens with `useExisting`. Docker callers use `docker/contracts` and `DockerModule`. Device code observes runtimes and runs guest commands through `device-runtime/contracts`, not Docker ports. Automations use `ANDROID_APPS_AUTOMATION`.
- Browser/server DTOs live in `apps/web/src/shared/contracts`. Client modules may import a server-owned module to invoke a Server Action if its first directive is `'use server'`. Ordinary browser requests use the BFF. The edge routes viewer media, authorized event subscriptions, terminal connections and backup file transfers (`/backups/transfer/`) and volume image uploads (`/virtual-machines/transfer/`).
- Keep TypeScript strict, validate untrusted values at boundaries, and avoid nested ternaries.

## Runtime invariants

- Managed app list and detail reads use stored state. Reconcile Docker explicitly. Guard lifecycle claims, handoffs and writes by reservation and runtime identity. Drain admitted work before Stop or Remove. Preserve shared or untracked profile volumes during cleanup and all profiles during Recreate.
- Enforce the trusted owner's open-device limit in the reservation transaction, including workflow startup and external attachment. Authorize attachment, startup and profile changes separately. Bind external operations to the current verified attachment.
- Firewall changes share the per-app policy gate. Guard restricted startup before Docker starts. Preserve protection until policy installation succeeds or the runtime is confirmed stopped or removed. A bulk replacement requires complete inventory. Stage changes before applying host rules, commit the forwarding jump and chains atomically, and recover from the last committed rules after rollback failure.
- Preserve the identity and ordering of workflow runs and events through cancellation, replay and restart. Reauthorize the account, commands and target before preparation. Bind mutating AI actions to fresh evidence. Raw AI shell access requires a separately authorized one-run allowlist.
- Gate new work on the owning feature's effective state. Preserve the feature's disable policy, permission checks, revocation and cleanup paths. Account changes commit pending viewer revocation with the access change. Verify the initiating session and capabilities again after minting a viewer grant.
- The display sidecar owns scrcpy sources. A consumer disconnect releases its own transport. Changes to ADB or scrcpy startup, socket acquisition, retry or cleanup ordering require the [manual ReDroid verification](apps/display-sidecar/README.md#protected-scrcpy-lifecycle).
- Keep APK publication, owner records and orphan deletion serialized by content hash. The managed GApps worker runs without root, secrets or the Docker socket. Hold its operation slot through cancellation and cleanup.
- Use `getCurrentUser()` for protected web operations. The protected routing shell and forced-password-change flow, including its setup-screen restore, may use `getAuthenticatedUser()`. Keep secrets and raw upstream failures out of public results, client bundles and logs.

## Documentation

- `README.md` and `docs/` are for people running Rebroid: setup, configuration, usage and troubleshooting. Keep them short and free of implementation details. Update the relevant [guide](README.md#documentation) when setup, configuration or an operator procedure changes.
- Architecture and development detail belongs in `CONTRIBUTING.md` or the owning app's `README.md`.
- Keep research, proposals and review notes in `docs/research/`.

## Agent skills

### Issue tracker

Agent issues and specs are markdown files under `docs/research/issues/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, each written as its own name in a `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`, both created lazily. See `docs/agents/domain.md`.
