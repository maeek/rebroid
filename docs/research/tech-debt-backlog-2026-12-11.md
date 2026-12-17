# Tech-debt backlog — 2026-12-11

Fourth review pass, after the `@rebroid/core` merge and the orchestrator, sidecar and web refactors.
Five read-only reviewers: orchestrator runtime, orchestrator automations/settings, web, display sidecar + infra,
and a regression review of the refactor commits. Tags: **NEW** found this pass, **LEFT** left over from earlier passes,
**REG** introduced by the recent refactors. Severity / effort (S/M/L).

The regression review found no Critical or High problem in the refactors: quota gate placement, guarded external-device
updates, lifecycle-job queries, release-before-finish, dispatch-after-commit, keyring precedence, stored webhook JSON,
route statuses, `useValueChange` call sites, the core export map and the non-root sidecar all check out.

## Status

All three waves are done and uncommitted; the full `pnpm check` passes. Every item except 18 and 36 is addressed, with the remainders below.

- **Skipped by decision:** 36 (images are built only on release, as intended). **Not done:** 18 (needs a real image build).
- **Partly done, remainder:**
  - 28: done. Docker and container-images services raise `RequestRejectedError` (guest command failures included), and the global error filter answers it with the same status, code and message as before.
  - 25: the 34 `kind === 'external'` checks stay; they narrow types or encode attachment rules rather than guard unsupported operations.
  - 19: device file transfer and host capabilities moved to device-runtime contracts. 17 non-spec android-apps files still import `docker/` (from 31), all for provisioning containers, volumes, networks, images and the sidecar network, which AGENTS.md assigns to `docker/contracts`.
  - 35: 7 `set-state-in-effect` disables remain (from 21), all justified (URL-param openers, resize, run events, editors).
  - 33: the ScrcpyService source run still reaches capture attempts through the host's late-bound factory, on purpose.
- **Needs a manual run before release:**
  - ReDroid: scrcpy launcher, sockets, controls and diagnostics moved; WebRTC/WebSocket cleanup steps renamed; boot and ADB readiness loops split; viewer target split; ADB target preparation moved to its own module.
  - Viewer in Chromium and Firefox: worker split, rolldown bundle, log and embed reads now via React Query.
  - Test stack: firewall-agent secrets volume and entrypoint copy, `/api/health` healthcheck, root `.dockerignore` exclusions, digest-pinned images, save/load scripts via bake, the new CI jobs.
  - Pages against a live orchestrator: strict response schemas return 502 on unknown enum values or missing required fields.
- **Behaviour changes:** settings file edits by hand are picked up only after a restart; API tokens grid switches at 380px instead of 360px; e2e needs a build with `ENABLE_SKELETON_CONTRACT_ROUTE=1`; external-device errors use catalog wording; reopening the logs dialog re-reads logs; the firewall agent's stale reply is reported separately and never retried with a fresh generation; saving images needs Docker Buildx.
- **Open question:** when no capability matches the goal, the AI agent is offered every optional capability the run granted, including network-policy changes. That behaviour is older than this pass.

## Fix first (correctness, security, data growth)

| # | Item | Where | Sev / effort | Tag |
|---|------|-------|--------------|-----|
| 1 | Raw upstream error text persisted in user-visible fields (`run.error`, trigger `lastError`, scheduled task error) via `getErrorMessage`, which returns upstream `message`/`detail`/`body` text | orchestrator `runner/automation-run-execution.service.ts:134`, `services/automation-triggers.service.ts:500`, `scheduled-tasks/services/scheduled-task-runner.service.ts:69`, `common/error-message.ts` | High / S | NEW |
| 2 | Ad hoc AI runs, events and step results are never pruned; retention filter excludes `ephemeral-ai-%`; only a user "clear" deletes them | `automations/persistence/automation-runs.repository.ts:33,437` | High / S (needs a retention decision) | NEW |
| 3 | Orchestrator responses cast without validation in web: 173 generic call sites, 4 pass a parser; `emptyRequest`/`jsonRequest`/`streamRequest` cannot take one | web `server/orchestrator/request.ts:69,179,181,197` | High / L | LEFT |
| 4 | Account writes queue behind viewer revocation: one global queue, full-directory read per mutation, 20 s revocation awaited inside the queue; name/avatar edits also revoke; bulk user actions now fire N of these | web `server/auth/user-store.ts:70,127`, `user-account-service.ts:121,130` | High / M | LEFT (worse after bulk migration) |
| 5 | 33 of 39 Server Action files have no input schema (~110 actions); e.g. save-web-settings accepts any `Partial<WebSettings>` although `webSettingsSchema` exists | web `server/web-settings/actions/save-web-settings-action.ts:9` | High / M | LEFT |
| 6 | Sidecar HTTP clients: unbounded/unvalidated bodies, 4 different timeouts, only one honours `OperationDeadline`; broker feature-sync failures swallowed; firewall-agent client unbounded, casts JSON, maps 409 "stale" to a generic Error | orchestrator `docker-sidecar-api.service.ts:272`, `android-apps-display-sidecar.service.ts:136,271`, `android-apps-sidecar-adb.service.ts:428`, `external-adb-broker.client.ts:335,430`, `network-policy/services/firewall-agent-client.service.ts:141-160` | High / M | LEFT + NEW |
| 7 | firewall-agent (host network, NET_ADMIN) mounts the whole `shared-secrets` volume and can read the broker secret; it only needs `rebroid-shared-secret` | `deploy/compose.yaml:35`, `apps/firewall-agent/src/config.ts:18` | Medium / S | NEW |
| 8 | Silent failures: unattended external attachment release dropped without log; webhook `authorize()` failures (incl. bugs) become `unavailable` without log; cancellation write retries unlogged | `automation-runner-target.service.ts:126`, `workflow-webhooks.service.ts:272`, `automation-runner.service.ts:349` | Medium / S | NEW |
| 9 | Workflow delete removes triggers then workflow outside one transaction; TypeORM-built tables declare no foreign keys (events deleted by hand); `workflow_webhook_listeners.workflowId` unindexed | `automations.service.ts:82-90`, initial migration `:291`, webhook schema | Medium / M | NEW |
| 10 | New bulk container "start" (uncommitted work) bypasses `runBulkAction`, counts skipped running containers as started, menu count includes ineligible ones, no success variant | web `features/platform/hooks/use-runtime-container-actions.ts:78-104`, `runtime-containers-section.tsx:244` | Medium / S | NEW |

## Regressions / follow-ups from the refactors (all Low)

| # | Item | Where | Fix |
|---|------|-------|-----|
| 11 | `next dev` (Turbopack) ignores the webpack `@rebroid/source` condition, so dev reads `packages/core/dist`; fresh clone dev fails until core is built | web `next.config.js:19-23`, `dev.sh:26` | `turbopack.resolveAlias` to source, or `--webpack` in dev |
| 12 | Entrypoint publishes the sidecar secret copy next to `ORCHESTRATOR_SHARED_SECRET_FILE`; a read-only secrets mount makes `mktemp` exit the container under `set -eu` | `apps/orchestrator/docker-entrypoint.sh:27-37,53` | Always publish to `/app/secrets/display-sidecar-secret`; warn on failure |
| 13 | Sidecar secret lookup stops at the first existing file even if unreadable | `display-sidecar/src/modules/shared/sidecar-config.service.ts:161-171` | Continue to next candidate on read error |
| 14 | `useRowSelection` keeps ids hidden by a filter; they reappear selected when the filter clears (actions still only hit visible rows) | web `shared/ui/data-grid/use-row-selection.ts:12-19` | Prune stored ids when rows change, if the old behaviour is wanted |
| 15 | Keyring file re-read on every webhook issue/reveal; a later unreadable file gives 503 although startup keys are held | `database/workflow-keyring.ts:59-80` | Return early when `fileKeyring` is set |
| 16 | `usePickerOptions` passes its `read` function as a `useValueChange` value; an inline function would loop | web `hooks/use-picker-options.ts:13` | Drop from deps or document |
| 17 | Viewer build hand-transpiles `node_modules/@rebroid/core/src/android/viewer-messages.ts`; any future import breaks the viewer at runtime | `display-sidecar/scripts/build-viewer.mjs:35-49` | Bundle with esbuild using the source condition |
| 18 | Web Docker build relies on pnpm symlinking `@rebroid/core` (hand-made links were removed) — expected fine, unverified | `apps/web/Dockerfile:15-19` | One `docker build` of web |

## Architecture and boundaries

| # | Item | Where | Sev / effort | Tag |
|---|------|-------|--------------|-----|
| 19 | device-runtime boundary half-migrated: 31 android-apps files import `docker/` (39 contract imports); device code catches `ContainerCommandFailedException` (an HTTP `ConflictException`); `ViewerTargetStatus`/`ContainerCommandResult` from docker.types; `findContainerByName` via Docker lifecycle port | android-apps `runtime-data-files.service.ts:440`, `android-boot-probe-reporter.ts:29`, `provisioning-apk.service.ts:229`, `application-failure.ts:61`, `power.service.ts:252`, `removal-cleanup.service.ts:72` | High / L | LEFT |
| 20 | `DOCKER_ENGINE` exposes raw Dockerode; 5 android-apps services inject it only to classify errors | `docker/contracts/docker-engine.port.ts:7` | High / S | LEFT |
| 21 | AI provider code has no owning module: 1,081 lines in `common/` importing `settings/contracts` (wrong direction), ~2,087 in settings; module-level billing Map | orchestrator `common/ai-provider-*.ts`, `common/openai-*.ts` | High / L | LEFT |
| 22 | `OrchestratorSettingsStore` god document; read+parse+normalise of the whole JSON file on every call (15 call sites, incl. per OCR call and per firewall request); settings ↔ feature-flags cycle | `settings/orchestrator-settings-store.ts:62,218` | Medium-High / M | LEFT + NEW |
| 23 | `DockerSidecarPort` mixes network, ADB, health, display sessions and repair; 3 `Promise<unknown>` methods; ADB logic in docker module (`probeTcpTarget` runs `node -e` via exec) | `docker/contracts/docker-sidecar.port.ts:40-42`, `docker-sidecar-adb.service.ts:288` | Medium / M | LEFT |
| 24 | Folder cycles: `android-apps/common` holds root controller/facade/transition service and imports lifecycle/viewer/provisioning/network/external; docker inventory ↔ containers/images/networks utils | android-apps/common, docker/inventory | Medium / L | LEFT |
| 25 | External automation adapter stubs 10 of 21 operations; 34 `kind === 'external'` branches in 15 files; adapter still injects TypeORM repository | `external-automation-device.service.ts:37,172-193` | Medium / M | LEFT |
| 26 | Business logic in web route handlers (101-line search, page search), route handlers import from `@/features`, `ShellUser` DTO in features, activity export re-implements `requireAdmin` | web `app/api/bff/search/route.ts:23-124`, `search/page/route.ts`, `server/auth/shell-user.ts:4`, `app/api/activity/export/route.ts:14-16` | Medium / M | LEFT |
| 27 | External-device error mapping duplicates the catalog (2 messages verbatim); 90-line operation if-chain; 10.7% line / 0% branch coverage | web `server/orchestrator/external-devices/operations.ts:127-273` | Medium / S | LEFT |
| 28 | Error codes not type-checked: 14 raw `code: '...'` throw sites bypass `errorBody()`; HTTP exceptions thrown in Docker adapters (18 sites) | feature-flags.service, apk-*, workflow-webhook*, automation-run-requests, docker platform services | Medium / S–M | NEW |
| 29 | Ad hoc string vocabularies: 43 `requiredPermissions` typed `string[]`; `x-rebroid-allow-broad-egress`, `x-orchestrator-secret`, `x-rebroid-sidecar-secret` literals (log redaction list is hand-kept) | automation-command.types.ts:67, http-platform.ts:20-21, docker-terminal-authorization.service.ts:52 | Medium-Low / S | LEFT |
| 30 | Duplicated wire unions: screen orientation (6 copies, already in sidecar contracts), display session status (7 copies); broker client hand-writes zod instead of using display-sidecar contracts | orchestrator + display-sidecar adb/display DTOs | Low / S | LEFT |

## Size and complexity

| # | Item | Sev / effort |
|---|------|--------------|
| 31 | Orchestrator long methods: `observeAndroidBoot` 167, `waitForRedroidAdbFromSidecar` 166 (indent 14), gapps `build()` 144, `createFirewallAgentServer` 141, `execInContainerWithOutput` 141, `runWorker` 115, `deriveStatusDetail` 107, `connectContainerToNetwork` 96, `prepareContainer` 95; viewer-network service 689 lines | Medium / M each |
| 32 | Webhooks repository grew to 740 lines of raw SQL with no own spec; other unspecced large files: automation-runs.repository 461, AI action executor 449, definition normalizer 407, runner target 405, webhooks controller 297, OCR sidecar service 308 | Medium / M |
| 33 | Sidecar: ScrcpyService still 1,215 lines with a 30-member host object and a SourceRun→host→CaptureAttempt cycle (protected lifecycle, needs ReDroid run); external-adb-attachments 843 (`verify` 133), adb.service 644, display-session 567, `negotiate` 229, media worker 1,352 lines with 62 module-level `let`s; viewer factories `createControlChannel` 438, `createWebrtcStream` 429, `createDisplayStream` 424; gateway `handleConnection` 172 | Medium / M–L |
| 34 | Web large stateful components: shortcut-editor 523 (16 useState), registration-dialog 508, automation-triggers-page 521, device-connection 601 (module-level mutable Set), data-grid-table 946, docker-metrics-dashboard 744; wide props (DataGridWorkspace 31, ContextSection 27, useAiAgentRunActions 20) | Medium / L |
| 35 | Web data fetching in three patterns: React Query (15 files), effect + AbortController (20), attempt-counter retry (11); never-expiring `healthCache`; raw `setInterval` poller; ~9 of 21 set-state-in-effect disables would disappear with `useSyncExternalStore`/React Query (one cookie re-read causes a layout shift in the sidebar) | Medium / L |

## Tooling, CI and infra

| # | Item | Sev / effort | Tag |
|---|------|--------------|-----|
| 36 | No image build in CI before release; publish bake has no cache | High / M | NEW |
| 37 | `test:backend-services` (pytest, compose wiring, gapps fixture) not in CI | High / S | LEFT |
| 38 | No digest pins on 12 `FROM` lines (Dependabot docker can maintain them) | Medium-High / S | LEFT |
| 39 | No ESLint for display-sidecar or firewall-agent (`lint` = tsc, so `pnpm check` runs tsc twice); 48 silent catches, 45 fire-and-forget `void`, 3 `any`; `.prettierignore` exempts control-channel.ts, display-stream.ts and scrcpy.service.ts | Medium / M | LEFT |
| 40 | Image list in 6 places (compose ×2, bake, save, load, wiring check); gapps-patcher built three ways, `:latest` vs `:local`; dead `NEXT_PROXY_CLIENT_MAX_BODY_SIZE` build arg | Medium / M | LEFT + NEW |
| 41 | Engine variable spelled four ways; reset scripts hard-code `docker` and fail on Podman-only hosts | Medium / S | LEFT + NEW |
| 42 | CI efficiency: `.turbo` cache not persisted; unpinned `pnpm dlx jscpd` in the gate; knip runs twice | Low-Medium / S | NEW |
| 43 | Dead config: per-app `.dockerignore` (specs/READMEs bust layer cache), `apps/display-sidecar/.github/dependabot.yml`, 3 stale `.prettierignore` entries, `network-isolation` domain in dependency-cruiser, no boundary rules for the sidecar | Low / S | LEFT + NEW |
| 44 | Web healthcheck renders `/login` and treats <500 as healthy with hard-coded port; apt `Check-Date=false` ×3 in sidecar Dockerfile; OCR README wheel version drift | Low-Medium / S | NEW |
| 45 | Web coverage thresholds 27/25/23/28 vs actual 68.9/62.9/61.3/71.1 | Low / S | LEFT |
| 46 | Test fixtures in production tree: 719-line skeleton-contract-test route (env-gated), 41 `*preview*` files (3,626 lines); `shared/testing` imports features | Low / M | LEFT |
| 47 | Small: single-module helpers in orchestrator `common/` (docker-name, not-found, string-format, json-array, number-range); `normalizePublicAiText` in core has one consumer; implicit `SerialQueue` DI singleton duplicating `SqliteAdmission`; unbounded `getContainerLogs`; arbitrary font sizes (16) without a token; container uptime seconds frozen between minute ticks; custom dashed empty state in allowed-endpoints-section; external devices layout awaits `requireFeature` above Suspense with no `loading.tsx` | Low / S | mixed |
| 48 | Untested invariant paths: DockerOperationExecutorService (355), AndroidAppsStateWriterService (identity-guarded writes), ExternalDeviceAttemptsService, ExternalDevicesSweeperService, LifecycleBackgroundJobRunnerService, provisioning APK service, terminal stream ack/stall/re-auth | Medium / M | NEW |
