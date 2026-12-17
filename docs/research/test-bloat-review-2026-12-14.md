# Unit test bloat review — 2026-12-14

I reviewed all 918 unit spec files (~143k lines; Playwright e2e excluded) and flagged **132 findings** worth about **2,300 removable lines** (~1.6%). No whole area is bloated. Most suites guard real behaviour, and the large lifecycle, firewall, scrcpy, auth and workflow-ordering specs were all kept.

Method: a production-only knip scan (test files excluded) to find code that only tests use, then a per-file read of every spec in seven slices. I spot-checked the strongest claims against git and the source.

> **Working tree note:** another session has uncommitted cleanup in progress (67 files). It already removes `canRunBulkContainerAction`, `summarizeContainerBulkActionResults`, `formatContainerPorts` and `quick-glance-card.tsx`, along with their tests. Those items are marked *(in tree)* below. The orchestrator migrations were also just squashed into one v0.8.0 migration (1a89c86f), so re-check line numbers before editing.

Categories: **A** dead target · **B** tautological · **C** duplicate · **D** brittle/implementation detail · **E** trivial or library behaviour.

## 1. Dead targets: tests for things that no longer exist (highest value)

### Tests that can never fail
These assert that removed things are absent, or they mock imports nobody makes.

| Test | What's dead |
|---|---|
| web `features/applications/pages/create-app/page-entry.spec.tsx:5-8,16,25,30-40` | mocks `loadExternalDeviceInventory`, which `page-entry.tsx` no longer imports (0 hits); its `.not.toHaveBeenCalled()` checks are vacuous |
| web `features/applications/detail/app-workspace-content.spec.tsx` (whole) | "every viewport" and the `tablist` checks are left over from removed per-viewport tabs; the Diagnostics href is already in `app-resource-navigation.spec.tsx:63` |
| web `features/applications/detail/app-resource-navigation.spec.tsx:67-69`, `app-resource-home.spec.tsx:155` | assert there is no Workspace/Streaming/Clipboard link; those items were removed |
| web `features/shell/components/protected-shell.spec.tsx:35-37` | assert there is no 'Services' link or 'System' button; neither name exists anywhere |
| web `features/applications/pages/register-device/registration-dialog.spec.tsx:86` | asserts there is no USB radio; USB is now a button, with 0 radios in production |
| web `features/applications/viewer/display/display-viewer-stream-status.spec.ts:146-167` | the "removed fps metric" and "retired unversioned contract" payloads fail validation for unrelated reasons, so they prove nothing (rewrite as `{...validMessage, fps: 60}` or delete) |
| web `features/loading/platform-route-loading.spec.tsx:61-63` | three negative assertions per row against overview content that skeletons rendered in isolation never import |
| orch `automations/vision/automation-vision.service.spec.ts:81,83-125` | no `visionModel` is passed, so `locateSafe` can't run and `not.toHaveBeenCalled` can never fail |

### Commands, formats and branches nothing produces
| Test | Evidence | Production code that can go with it |
|---|---|---|
| orch `automations/definition/automation-definition.service.spec.ts:110-133`, "omits the unimplemented blockCidr/removeBlockedCidr/clearBlockedCidrs" | these names exist only in this spec ✔ verified | — |
| orch `automations/definition/automation-definition-normalizer.service.spec.ts:216-224`, "explains how to upgrade v1 definitions" | v2 already in v0.5.0 ✔ verified | the v1 branch at `automation-definition-normalizer.service.ts:57-61` |
| orch `automations/commands/android-automation-command-schemas.spec.ts:21-30`, "rejects flat swipe coordinates" | `startX` was never accepted (`git grep v0.7.0`) | — |
| orch `automations/webhooks/workflow-webhooks.service.spec.ts:317-323,366-375`, the legacy NULL `sealedCapability` segments | every create and rotate since webhooks were introduced (e5a9270f) seals the capability | the "Rotate this older webhook URL" branch at `persistence/workflow-webhooks.repository.ts:288` |
| orch `backups/restore/restore.service.spec.ts:440-460`, a result written "before egress routes" | backups and egress are in no release tag ✔ verified (both 2026-12-13, after v0.7.0) | the `?? []` fallbacks at `restore-files.ts:112-116,131-135` |
| orch `backups/archive/manifest.spec.ts:114-120`, a v1 manifest without `protection` | written by unreleased b4669f6e only | `.default('passphrase')` in `manifestV1Schema` |
| orch `backups/archive/manifest.spec.ts:170-175`, "older v1 manifest options" | `includeExternalAdbKey` has existed since the first backup commit | — |
| orch `egress-gateways/services/egress-gateway-availability.service.spec.ts:85-95`, an agent without `egressRouting` (medium confidence) | the agent always sends it and ships with the orchestrator | the fallback at service lines 104-109 |
| sidecar `external-adb/desktop-mode.spec.ts:52-59,96,101-110` | `parseDesktopMode` has 0 production callers | `desktop-mode.ts:140-144` |
| web `features/shortcuts/workflow-shortcuts.spec.tsx:67-77`, `managed`/`external` scope | production only ever passes `scope: 'all'` | the `scope === 'external'` branch at `workflow-shortcuts.tsx:11` |
| web `features/auth/components/login-card.spec.tsx:105-127`, desktop true/false | `getLandingPath` always returns `/devices`; collapse to one case | — |
| web `features/settings/scheduled-tasks/.../scheduled-tasks-page-skeleton.spec.tsx` (whole) | the `scheduler-summary-skeleton` testid has 0 hits outside the test | — |
| web `platform/components/runtime-containers-section-model.spec.ts` (2 cases), `container-detail-utils.spec.tsx` | *(in tree)* | *(in tree)* |
| web `automations/automations-page/list/automations-table-model.spec.ts` (whole) | no `automations-table-model.ts`; every case duplicates other specs ✔ verified | — |

## 2. Duplicates (same behaviour, same level)

**Orchestrator**
- `android-apps/provisioning/utils/redroid-runtime.utils.spec.ts` (whole, 49 lines). It retests the `@rebroid/core` function already covered in `packages/core/src/android/redroid-runtime.spec.ts`, and it is the only file in its folder ✔ verified.
- `docker/engine/services/docker-engine.service.spec.ts:107-125,127-152,177-194,243-267`. Retry, serialize, coalesce and timeout are already covered in `docker-operation-executor.service.spec.ts`; the engine only delegates (88 lines).
- `docker/sidecar/services/docker-sidecar-logs.spec.ts:128-200`. The global error mapping is already in `platform/http-platform.spec.ts` (73 lines).
- `egress-gateways/controllers/egress-gateways.controller.spec.ts:171-191`. Same as `http-platform.spec` and `egress-gateways.service.spec.ts:648`.
- `automations/definition/automation-definition.service.spec.ts:276-304,395-426,428-448`. Sibling-branch refs, duplicate ids and repeat bounds are all already in `automation-definition-normalizer.service.spec.ts` (82 lines).
- `automations/ai/automation-ai-chat-client.service.spec.ts:106-138,179-227`. Already covered by `ai-provider/ai-provider-request.spec.ts` and `automation-ai-harness.service.spec.ts:229` (82 lines).
- `automations/ai/automation-ai-execution-policy.spec.ts:45-80`. Already covered by `automation-ai-capability-policy.spec.ts`.
- `automations/persistence/automation-runs.repository.spec.ts:280-298`. Already covered more thoroughly by `application-workflow-history.spec.ts:239,321`.
- `automations/controllers/application-workflow-history.contract.spec.ts:44-73` and `dto/automation-trigger.dto.spec.ts:16-28,44-46,55`. Generated==committed OpenAPI is already checked in `automation-controllers.spec.ts:105`.
- `database/migrations/orchestrator-migrations.spec.ts:92-101`. Same as `schema-compatibility.spec.ts:41-48` (re-check after the migration squash).
- `platform/pino-nest-logger.spec.ts:23-32`. Same as `packages/core/src/logging/nest-pino.spec.ts:5-13`.
- `health/ocr-sidecar-health.service.spec.ts:106-117`. Same as `ocr-sidecar.service.spec.ts:117-137`.
- `ai-provider/ai-provider-http.spec.ts:46-49`, `common/container-image-reference.spec.ts:24-34`, `common/errors/public-failure-message.spec.ts:49-53`. Small same-file or adjacent duplicates.
- firewall-agent `server.test.ts:1004-1050`. Same as :209-246; move the `"not-json"` input there.
- sidecar `scrcpy/scrcpy-control-codec.spec.ts:26-34`. Duplicates the wire spec; better, move its unique cases there and delete the file.
- core `android/command-line.spec.ts:22-27`. Same branches as :10-15.

**Web**
- `retainVisibleSelectedIds` is tested in four places: `apps-list-selection.spec.ts:23-27`, `automation-triggers-page-model.spec.ts:194-199`, `firewall-settings-model.spec.ts:88` and the table-model spec. Keep one test, next to `shared/model/visible-selection`.
- Grid href builders are retested per section in `runtime-images-section-model.spec.ts:26-33`, `runtime-networks-section-model.spec.ts:26-33,55-72` and `runtime-grid-query-utils.spec.ts:40-42`.
- `viewer/display/display-viewer-surfaces.spec.ts:78-132`. Same file :223 and `display-viewer-url.spec.ts` already cover it (55 lines).
- `create/create-app-google-play-guidance.spec.tsx` (whole). Already covered by `create-app-form.spec.tsx`; replace it with one case for the "Build Google Play image" link.
- `create/device-form/device-apk-row.spec.tsx`. Same numbers as `lib/http/upload-transfer.spec.ts:31` (low priority).
- `ai-agent/chat-event-views/chat-event-view.spec.tsx:24-36`, `loading/page-loading-states.spec.tsx:85-91`, `external-devices/device-profile.spec.ts:22-25`, `settings/backups/restore-backup-dialog.spec.tsx:204-218`, `create-group-dialog.spec.tsx:49-56`.
- `server/persistence/database.spec.ts:385-391,281-284,104-119`, `server/orchestrator/request.spec.ts:145-152`, `server/actions/safe-action.spec.ts:41-49`, `server/preferences/ui-settings-route.spec.ts:147-164` (trim to one accept and one reject row), `server/orchestrator/platform/client.spec.ts` (merge three DELETE cases), `application-action-selectors.spec.ts:153-179` (merge).
- `shared/model/theme/use-accent-color.spec.tsx:25-37`, `shared/ui/ai/ai-message.spec.tsx:20-35`, `lib/http/upload-transfer.spec.ts:59-61`, `components/ui/theme-contrast.spec.ts:247-251`, `base-ui-wrappers.spec.tsx` toast case.

## 3. Tautological or pass-through (assert the mock or the literal)

- orch `android-apps/persistence/android-applications.repository.spec.ts:14-74`, the mocked-TypeORM "capability ports" block (62 lines; the real-DB test at :310 covers it).
- orch `automations/controllers/workflow-webhooks.controller.spec.ts:49-77,266-278`. Nine one-line delegations, plus undefined passthrough.
- orch `docker-maintenance/prune/controllers/docker-maintenance-prune.controller.spec.ts` (whole) and `docker/sidecar/utils/docker-sidecar.utils.spec.ts` (whole).
- orch `scheduled-tasks/services/scheduled-tasks.service.spec.ts:140-146,217-241` and `scheduled-task-actions.service.spec.ts:38-52`.
- orch `android-apps/network/services/android-apps-egress-route.service.spec.ts:317-330` and `android-apps/runtime/services/android-apps-runtime-access.service.spec.ts:34-56`.
- sidecar `scrcpy/scrcpy-service-collaborators.spec.ts:14-58`. Reads a private field to check constructor wiring.
- core `automation/metadata.spec.ts:12-17,23-29`. Keep only the `unaryOperators ⊂ conditionOperators` invariant.
- web: `ai-run.model.spec.ts:30-36`, `ai-agent-chat-session-model.spec.ts:133-145` (assert the `rawShellPolicy='deny'` default instead), `downloads-tools-section-model.spec.ts:26`, `chat-event-view.spec.tsx:55-59`, `create-app-form-model.spec.ts:25-31`, `app-icon-skeleton.spec.tsx` (whole), `server/backups/restore-service.spec.ts:216-220`, `server/platform/docker-diagnostics.spec.ts:17-21`, `network-policy-actions.spec.ts:258-279`, `general-settings-fields.spec.tsx:6-16` (low confidence), `components/ui/section.spec.tsx:8-40`.

## 4. Trivial or library behaviour

- orch `config/app.config.spec.ts:25-75`. Four copy-pasted zod-bound cases; collapse to one `it.each`.
- orch `common/cron-schedule.spec.ts:5-22` (tests the `cron` library), `apk/utils/apk-image.utils.spec.ts:9-14`, `automations/definition/automation-definition-normalizer.utils.spec.ts:11-17`, `automations/services/automation-triggers.service.spec.ts:500-523` (class-validator on a DTO).
- orch `platform/openapi-domain-contract.spec.ts:30-69`. Bare `toBeDefined` route-presence checks.
- web: `settings/users/group-edit-page-model.spec.ts` (whole, 64 lines of field copying), `user-edit-page-model.spec.ts:38-47`, `activity-presentation.spec.ts:14-23`, `backup-presentation.spec.ts:92-95`, `runtime-images-section-model.spec.ts:35-38`, `app-inactivity-timeout-field.spec.tsx` (whole), `app-container-runtime-section.spec.tsx:6-29`, `hooks/use-polling-query.spec.tsx:68-85` (React Query's own dedupe), `viewer-streaming-preset.spec.ts` (whole), `request.spec.ts:107-112`, `safe-action.spec.ts:29-39`, `external-devices/operations.spec.ts:261-266`.

## 5. Brittle: Tailwind classes, test ids, exact log text

Trim the class or token assertions and keep the behavioural ones:
- Whole files: `components/ui/surface.spec.tsx`, `ai-agent/chat-event-views/tool-event-view.spec.tsx`, `settings/orchestrator/ai-providers/ai-provider-page-skeletons.spec.tsx`.
- Lines: `toast.spec.tsx:17,66-76`, `ai-agent-tools-section.spec.tsx:224-236,330`, `desktop-mini-player.spec.tsx` (8 class/easing lines), `system-resources-content.spec.tsx:119-120`, `build-section.spec.tsx:30`, `gapps-page-client.spec.tsx:161,163`, `infrastructure-service-page.spec.tsx:50`, `services-page.spec.tsx:107-108`, `runtime-inventory-loading.spec.tsx` (pixel widths), `provider-health-badge.spec.tsx:136`, `webhooks/editor.spec.tsx:134-135`, `auth-flow-backdrop.spec.tsx:113`, `neutral-loading-states.spec.tsx:72`, `search-field.spec.tsx:24,54-65`, `state-view.spec.tsx:32`, `service-health-notice.spec.tsx:14-15`, `logs-console.spec.tsx:55,174,177`, `restore-in-progress-notice.spec.tsx:17`, `operator-client.spec.tsx:221-225`.
- `features/loading/protected-route-loading-contract.spec.ts`. Keep the route ↔ `loading.tsx` structure checks; drop the exact-JSX text matches. Keep the `requireAdmin()` grep until a behavioural test replaces it.
- orch `automations/runner/automation-runner.service.spec.ts:740-744` (exact warn list), `android-apps-apk-provisioning.utils.spec.ts:45-52` (exact shell text), `backups/archive/volume-exclusions.spec.ts:3-55,89-98` (copies the production list; the `it.each` at 100-175 already covers it).

## 6. Move, don't delete

- `automations/ai/core/streaming.spec.ts` tests `ai-provider/ai-provider-stream`. Move it to `ai-provider/ai-provider-stream.spec.ts`.
- `features/shortcuts/workflow-shortcuts.spec.tsx:43-65` tests platform-overview permission gating.
- `settings/scheduled-tasks/.../scheduled-task-schedule.spec.tsx` tests the shared `ScheduleValue`.
- `docker-engine.service.spec.ts:37-68` tests `dockerConnectionOptions`. Move it next to `docker-connection.factory.ts`, then drop the test-only re-export at `docker-engine.service.ts:23`.
- `runtime-container-detail.spec.tsx:140-144` is named "caps a long container command…" but its fixture is `'boot'` and it asserts nothing about capping. Fix the test.

## Checked and kept

Most exports that are "only referenced by tests" are **not** dead; they are internal helpers called within their own file. The list: `latestRuntimeActivity`, `runtimeShortId`, the APK resource-table readers, `stableStepId`, `currentTriggerConfigFormat` (it guards the v0.7.0 trigger upgrade), `withoutInlineImages`, `parseCidr`/egress split helpers, `IptablesAdapter`, `shouldRetryWithoutStreamControl`, `MASKED_API_KEY`, `AppManagePageSkeleton`, `PersonalShortcuts`, and about 30 web helpers. Their tests stay; the exports could be un-exported. `generic-automation-commands.service.spec.ts` is not a smoke test. `error-codes.spec.ts`, `theme-token-usage.spec.ts`, `page-layout-contract.spec.ts` and `error-handling-contract.spec.ts` read source text but enforce real conventions; they are better as lint rules than deleted.

## Real bug found on the way

`apps/orchestrator/src/common/container-image-reference.ts`: `resolveContainerImage` treats any first segment that contains `:` as a registry host. So `ubuntu:22.04`, a tag with no slash, is never prefixed with the configured registry. Docker counts the first segment as a registry only when a `/` follows it. The existing test passes only because its input carries a tag.
