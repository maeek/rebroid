# Leaving pre-release: readiness review (2026-12-13)

Baseline: v0.7.0, 36 commits on `dev` since. Read-only review; no code changed apart from the migration rule in `AGENTS.md` and `CONTRIBUTING.md`.

## Decisions (2026-12-14)

All blockers and should-do items below are accepted for the release, plus log verbosity. Specifically:

- **License:** AGPL-3.0-or-later. Add `LICENSE` with the official text, set `"license": "AGPL-3.0-or-later"` in every package.json, and finish the dependency check in `THIRD_PARTY_NOTICES.md` (Apache-2.0, MIT, BSD and LGPL dependencies are compatible; flag anything GPL-2.0-only or proprietary). External contributions after the license lands are under the same license (inbound = outbound), so no CLA is needed unless you want to relicense later.
- **Version display:** yes.
- **Deployment hardening, vulnerability scan in CI:** yes.
- **`feature.display-virtual`:** drop the Experimental label.
- **Migration edit check:** yes, if it stays quiet in normal work (see below).

### Log verbosity (new)

Today:

- Orchestrator: pino through Fastify with no level set (defaults to `info`) and Fastify logs every request at `info`.
- Display sidecar: the same Fastify default; `SCRCPY_SERVER_LOG_LEVEL` defaults to `debug`.
- Web: `server/observability/logger.ts` writes only warn/error.
- Edge nginx: an access log line per request; `error_log` at `warn`.
- OCR sidecar: Python `logging` with library loggers forced to `ERROR`.

Target:

- One level, `error | warn | info | debug`, shared by all services. Default `info`, where `info` means lifecycle events (start, stop, device created, backup done) and not one line per HTTP request. Request lines, polling and scrcpy detail move to `debug`.
- `REBROID_LOG_LEVEL` in `.env` sets the startup level. A **Logging** setting in server settings overrides it at runtime without a restart. It is stored in orchestrator settings, applied to pino with `logger.level`, and pushed to the web and sidecars.
- Edge access log off by default, on at `debug` (needs an nginx reload, or keep it as a separate setting).
- Never log secrets at any level; keep the existing redaction paths.

### Migration edit check

It only compares migration files that existed at the latest `v*` tag with the same files now. Adding new migrations, or editing ones added since the tag, never trips it, so in normal work it is silent. The web half fails only when `schema.ts` changes and `webSchemaVersion` does not. A comment-only edit to `schema.ts` would also trip it; that is rare.

## Blockers

Done on 2026-12-14 (uncommitted): all five below. Orchestrator refuses newer databases (`database/schema-compatibility.ts`), `pnpm migrations:check` in `check:static`, Compose images tagged `${REBROID_IMAGE_TAG:-latest}`, AGPL-3.0-or-later `LICENSE` and package fields, pre-release wording replaced with a support table and upgrade path.

1. **No license.** No `LICENSE` file; `apps/orchestrator` and `apps/display-sidecar` package.json say `UNLICENSED`; `THIRD_PARTY_NOTICES.md:17` defers the dependency-license check until a license is chosen.
2. **Releases are not pinned.** `deploy/compose.yaml:21,58,77,101,113,154` use `:latest`, but `docs/deployment.md:33-39,294-299` say checking out a tag matches the images. `docker compose pull` silently moves operators to the newest release and can mix versions. Use `${REBROID_VERSION:-<tag>}` stamped at release; the egress adapter already pins to the release tag.
3. **Orchestrator accepts a newer database.** `database.module.ts:43` runs `migrationsRun: true` with no check for unknown applied migrations. Web refuses (`runner.ts:79-81`), so a downgrade leaves web refusing while the orchestrator runs. Compare the `migrations` table with `knownOrchestratorMigrationNames()` at startup and fail.
4. **Nothing enforces the migration rule.** Add a `check:static` step that fails when a migration file present at the latest `v*` tag differs, and when `apps/web/src/server/persistence/schema.ts` changes without a `webSchemaVersion` bump and a new step.
5. **Pre-release wording and support policy.** `README.md:25`, `SECURITY.md:15`, `apps/web/PRODUCT.md:41`. Replace with a supported-versions table and an upgrade/support policy.

## Logging

**Done:** `REBROID_LOG_LEVEL` plus **Administration → Server → Logging** (orchestrator, web, display sidecar, external-adb at runtime; nginx and OCR at startup). Default `info` drops per-request logs; nginx logs only 5xx below debug. Not changed: scrcpy `SCRCPY_SERVER_LOG_LEVEL` (needs manual ReDroid verification).

## Should do before 1.0

- **Versioning policy:** state which surfaces are stable under semver (env vars, Compose services/volumes, workflow definitions, backup format, API) and an env var deprecation rule; nothing handles renamed variables today.
- **CHANGELOG and GitHub Releases:** none exist; `publish-images.yml` only pushes images. Add upgrade notes per release and a release checklist in `CONTRIBUTING.md`.
- **Upgrade guide:** `docs/deployment.md:281-301` hardcodes v0.7.0. Document the minimum upgrade path (fixtures start at v0.7.0), rollback = restore backup, and no downgrades.
- **Show the running version:** `REBROID_VERSION` only reaches backup manifests. Expose it in the UI and a health endpoint; all package.json versions are `0.1.0`. **Done:** `/health/live` returns `version`; System health shows it under This host.
- **Version workflow definitions:** `definitionJson` is cast without a version or validation (`automations-query.service.ts:46`, `automations-dto-mapper.service.ts:31`); same for trigger config and the orchestrator settings file (`orchestrator-settings-store.ts:141`). Cheap now, costly after users accumulate data.
- **Full schema drift test:** `createSchemaBuilder().log()` covers only a few entities (`orchestrator-migrations.spec.ts:288`). Run it over all entities after all migrations.
- **Require release fixtures:** fail publishing when the tag has no fixture directory per app.
- **Run Playwright in CI** (51 specs, no workflow runs them) and add a Firefox project.
- **Firewall agent hardening:** `compose.yaml:56-70` runs root on the host network with default caps; add `cap_drop: [ALL]`, `cap_add: [NET_ADMIN, NET_RAW]`, `no-new-privileges`. **Done:** also OCR sidecar (`cap_drop: [ALL]`, `no-new-privileges`); verified iptables/nft and agent start in podman with only these caps.
- **Per-service env:** every service reads the whole `.env` (`compose.yaml:25,62,87,104,127`), so admin password, `NEXTAUTH_SECRET` and AI keys reach the sidecars and firewall agent. **Done:** only `rebroid` reads `.env`; others get listed variables; enforced in `check-compose-wiring.mjs`.
- **Vulnerability scanning:** Dependabot exists, but nothing in `checks.yml` fails on a known advisory (add `pnpm audit`/OSV and an image scan).
- **Decide on `feature.display-virtual`:** still labelled Experimental.

## Nice to have

- SBOM, provenance and signing for images; floating `:1` / `:1.2` tags.
- Issue/PR templates and `SUPPORT.md` (bug template asks for version).
- Committed backup archive fixture from 1.0 so later releases test restoring it.
- OCR sidecar: `cap_drop`, `no-new-privileges`; document that port 3102 is plain HTTP on the private network.
- Delete the `initial-admin-password` file after the forced password change.
- State the support matrix: `linux/amd64` only, engine and kernel versions.

## Already in good shape

Generated first-run admin with forced change, generated secrets, timing-safe shared secret, Origin-based CSRF, DB-backed login rate limits, loopback-only internal services, no published device ports, digest-pinned base images, CSP/HSTS, web refuses newer schemas, backups refuse newer schemas and migrate older ones, release fixtures tested, no TODO/FIXME or skipped unit tests.
