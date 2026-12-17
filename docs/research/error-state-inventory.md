# Operator console error-state inventory

Temporary working checklist. Paths below are relative to apps/web/src. Shared components also cover callers that pass their failures through wrappers.
The checklist records source review by area. Automated and browser checks exercise representative failure paths, including missing data, partial results, stale data, retry, lost access and hydration. Physical hardware and every listed rendering site were not exercised individually.


- [x] Device inventory and external enrollment (12 rendering sites) — Combined overlapping inventory failures, kept available rows, and added actionable offline and failed-connect states with a retry that preserves the entered endpoint.
- [x] Shortcuts, shell and workspace search (9 rendering sites) — Kept saved shortcuts visible during refresh failures. Technical details can be expanded inside the rail. Search and shortcuts use the same external device artwork.
- [x] APK uploads, sharing and publication (10 rendering sites) — Separated failed loads from empty, filtered and missing-APK results. The operator can retry a read and inspect individual upload failures.
- [x] Managed device detail, lifecycle and configuration (32 rendering sites) — Reviewed lifecycle, configuration and deletion feedback. Managed viewer status retains its action, failure details and stable layout.
- [x] Viewer, files, terminal, controls and AI chat (25 rendering sites) — Reviewed reconnect, permission and output errors. Viewer route failures expose a reference and a return path. Runtime tool failures use the shared notice and diagnostic disclosure.
- [x] Workflow editing, scheduling, webhooks and runs (48 rendering sites) — Reviewed editor, trigger and run errors. Retention and device-run actions surface request failures at the action, with recovery text.
- [x] Platform services, Docker resources and overview (44 rendering sites) — Preserved available platform readings and useful actions during outages. Dependent failures are consolidated and support references are available on demand.
- [x] Authentication, accounts, preferences and administration (48 rendering sites) — Reviewed session expiry, account forms, preferences and provider settings. Inline validation and toast feedback wrap safely; provider status has a readable failure detail.
- [x] Route boundaries, missing resources and access (3 rendering sites) — Preserved navigation and access exceptions on server reads. Added a device-list exit and diagnostic reference to the viewer boundary.
- [x] Shared page, panel, grid, field, dialog and toast feedback (29 rendering sites) — Updated notice hierarchy, diagnostic disclosure and long-text wrapping across shared error surfaces. Status text and actions remain useful in narrow columns.
- [x] Next.js hydration — streamed shortcut rail and header portal — Deferred the header portal until the viewport subscription is hydrated. Tested both open and collapsed initial preferences against an already-mounted header.

## Device inventory and external enrollment

- `features/applications/list/apps-list.tsx`
- `features/applications/list/components/apps-list-bulk-dialog.tsx`
- `features/applications/list/components/apps-list-empty-state.tsx`
- `features/applications/list/components/apps-list-item.tsx`
- `features/applications/list/components/apps-selection-actions.tsx`
- `features/applications/pages/devices/device-inventory.tsx`
- `features/applications/pages/external-devices/availability-notice.tsx`
- `features/applications/pages/external-devices/device-connection.tsx`
- `features/applications/pages/external-devices/device-detail-tools.tsx`
- `features/applications/pages/external-devices/device-detail.tsx`
- `features/applications/pages/external-devices/page-client.tsx`
- `features/applications/pages/external-devices/page-entry.tsx`

## Shortcuts, shell and workspace search

- `features/shell/components/navigation-health.tsx`
- `features/shell/components/platform-health-context.tsx`
- `features/shell/components/recent-app-link.tsx`
- `features/shell/search/workspace-search-dialog.tsx`
- `features/shortcuts/device-shortcut-editor.tsx`
- `features/shortcuts/shortcut-editor.tsx`
- `features/shortcuts/shortcut-list.tsx`
- `features/shortcuts/shortcut-row.tsx`
- `features/shortcuts/workflow-shortcuts.tsx`

## APK uploads, sharing and publication

- `features/applications/apks/pages/apk-list-empty-state.tsx`
- `features/applications/apks/pages/catalog/catalog-upload-dialog.tsx`
- `features/applications/apks/pages/catalog/catalog-upload-queue.tsx`
- `features/applications/apks/pages/catalog/operator-client.tsx`
- `features/applications/apks/pages/catalog/operator-page.tsx`
- `features/applications/apks/pages/library/page-client.tsx`
- `features/applications/apks/pages/library/page-entry.tsx`
- `features/applications/apks/pages/library/ui/library-action-dialog.tsx`
- `features/applications/apks/pages/library/ui/library-inspector.tsx`
- `features/applications/apks/saved-apk-picker.tsx`

## Managed device detail, lifecycle and configuration

- `features/applications/components/app-icon-field.tsx`
- `features/applications/components/app-identity-section.tsx`
- `features/applications/components/app-inactivity-timeout-field.tsx`
- `features/applications/components/app-network-policy-editor-section.tsx`
- `features/applications/components/app-page-failure.tsx`
- `features/applications/components/app-resource-limit-fields.tsx`
- `features/applications/create/create-app-device-section.tsx`
- `features/applications/create/create-app-display-section.tsx`
- `features/applications/create/create-app-form.tsx`
- `features/applications/create/create-app-google-play-guidance.tsx`
- `features/applications/detail/app-network-page.tsx`
- `features/applications/detail/app-page.tsx`
- `features/applications/detail/app-resource-home.tsx`
- `features/applications/detail/app-status-notice-transition.tsx`
- `features/applications/detail/app-viewer-pane.tsx`
- `features/applications/detail/app-viewer-placement-button.tsx`
- `features/applications/detail/app-viewer-status-section.tsx`
- `features/applications/detail/app-workspace-content.tsx`
- `features/applications/detail/viewer-stream-issue.tsx`
- `features/applications/manage/app-manage-general-settings.tsx`
- `features/applications/manage/app-manage-icon-panel.tsx`
- `features/applications/manage/app-manage-network-policy-settings.tsx`
- `features/applications/manage/app-manage-profiles.tsx`
- `features/applications/manage/app-manage-technical-details.tsx`
- `features/applications/manage/app-manage.tsx`
- `features/applications/pages/application-viewer/page-entry.tsx`
- `features/applications/pages/create-app/page-entry.tsx`
- `features/applications/pages/external-viewer/external-workflow-run.tsx`
- `features/applications/pages/external-viewer/page-client.tsx`
- `features/applications/pages/external-viewer/viewer-controls.tsx`
- `features/applications/pages/register-device/registration-dialog.tsx`
- `features/applications/pages/register-device/wireless-pairing-panel.tsx`

## Viewer, files, terminal, controls and AI chat

- `features/applications/viewer/actions/app-automation-run-action.tsx`
- `features/applications/viewer/actions/app-viewer-delete-action.tsx`
- `features/applications/viewer/actions/app-viewer-power-action/runtime/runtime-actions.tsx`
- `features/applications/viewer/app-info/app-info-artifacts-section.tsx`
- `features/applications/viewer/diagnostics/app-startup-timings.tsx`
- `features/applications/viewer/display/display-viewer-embed.tsx`
- `features/applications/viewer/display/display-viewer-frame.tsx`
- `features/applications/viewer/display/display-viewer-shell/surface/surface-panel.tsx`
- `features/applications/viewer/display/display-viewer-shell/surface/viewer-clipboard.tsx`
- `features/applications/viewer/display/display-viewer-shell/surface/viewer-stream-overlay.tsx`
- `features/applications/viewer/display/display-viewer-splash.tsx`
- `features/applications/viewer/player/android-viewer.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-chat-events.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-transcript.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/ai-agent/chat-event-views/chat-event-view.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/ai-agent/chat-event-views/perception-event-view.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/ai-agent/chat-event-views/tool-event-view.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/files/downloads-tools-loading.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/files/downloads-tools-section.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/files/runtime-file-dialogs.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/files/runtime-file-list.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/files/runtime-file-upload-queue.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/runtime-tools-panel.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/workflows/app-workflow-run-details.tsx`
- `features/applications/viewer/tools/runtime-tools-panel/workflows/app-workflow-run-history.tsx`

## Workflow editing, scheduling, webhooks and runs

- `features/automations/automations-page/actions/ai/ai-run.action.tsx`
- `features/automations/automations-page/actions/files/push-file.action.tsx`
- `features/automations/automations-page/actions/network/cidr-action-fields.tsx`
- `features/automations/automations-page/actions/shared/action-fields.tsx`
- `features/automations/automations-page/actions/shared/definition-builders.tsx`
- `features/automations/automations-page/editor/automation-editor-actions.tsx`
- `features/automations/automations-page/editor/automation-editor-dialogs.tsx`
- `features/automations/automations-page/editor/automation-editor-page.tsx`
- `features/automations/automations-page/editor/automation-yaml-editor-section.tsx`
- `features/automations/automations-page/editor/monaco-yaml/automation-monaco-yaml-editor.tsx`
- `features/automations/automations-page/editor/saved-secret-field.tsx`
- `features/automations/automations-page/editor/workflow-input-settings.tsx`
- `features/automations/automations-page/editor/workflow-starts.tsx`
- `features/automations/automations-page/list/automations-table.tsx`
- `features/automations/automations-page/list/workflow-history-retention-control.tsx`
- `features/automations/automations-page/shared/automation-page-unavailable.tsx`
- `features/automations/automations-page/shared/automation-tags-input.tsx`
- `features/automations/automations-page/shared/run-workflow-on-device.tsx`
- `features/automations/automations-page/steps/editors/automation-condition-builder.tsx`
- `features/automations/automations-page/steps/editors/automation-step-block-settings-editor.tsx`
- `features/automations/automations-page/steps/editors/automation-step-yaml-editor.tsx`
- `features/automations/automations-page/steps/inspector/automation-step-inspector.tsx`
- `features/automations/automations-page/steps/list/automation-steps-list.tsx`
- `features/automations/automations-page/steps/outline/automation-step-outline-list-view.tsx`
- `features/automations/automations-page/steps/outline/automation-step-outline-row.tsx`
- `features/automations/automations-page/steps/value-ref/automation-input-bindings.tsx`
- `features/automations/automations-page/steps/value-ref/automation-reference-picker.tsx`
- `features/automations/automations-page/traces/automation-run-steps.tsx`
- `features/automations/automations-page/traces/automation-run-trace.tsx`
- `features/automations/automations-page/traces/automation-traces-page.tsx`
- `features/automations/automations-page/triggers/automation-trigger-form-dialog.tsx`
- `features/automations/automations-page/triggers/automation-triggers-page.tsx`
- `features/automations/automations-page/triggers/automation-triggers-table.tsx`
- `features/automations/pages/active-workflow-runs/all-runs-page-entry.tsx`
- `features/automations/pages/active-workflow-runs/page-entry.tsx`
- `features/automations/pages/automation-editor/page-entry.tsx`
- `features/automations/pages/automation-traces/page-entry.tsx`
- `features/automations/pages/automation-triggers/page-entry.tsx`
- `features/automations/pages/automations-list/page-entry.tsx`
- `features/automations/pages/webhooks/delivery-settings.tsx`
- `features/automations/pages/webhooks/editor-grids.tsx`
- `features/automations/pages/webhooks/editor.tsx`
- `features/automations/pages/webhooks/endpoint-actions.tsx`
- `features/automations/pages/webhooks/listener-dialog.tsx`
- `features/automations/pages/webhooks/method-field.tsx`
- `features/automations/pages/webhooks/page-entry.tsx`
- `features/automations/pages/webhooks/use-webhook-actions.tsx`
- `features/automations/pages/webhooks/webhook-action-dialogs.tsx`

## Platform services, Docker resources and overview

- `features/platform/components/platform-operations-content.tsx`
- `features/platform/components/platform-operations-section.tsx`
- `features/platform/components/platform-quick-glance-section.tsx`
- `features/platform/components/platform-recent-apps.tsx`
- `features/platform/components/runtime-containers-section.tsx`
- `features/platform/components/runtime-containers-table-parts.tsx`
- `features/platform/components/runtime-image-pull-form.tsx`
- `features/platform/components/runtime-image-pull-notice.tsx`
- `features/platform/components/runtime-images-section.tsx`
- `features/platform/components/runtime-networks-section.tsx`
- `features/platform/details/runtime-container-detail/container-detail-utils.tsx`
- `features/platform/details/runtime-container-detail/container-logs-section.tsx`
- `features/platform/details/runtime-container-detail/live-resources-section.tsx`
- `features/platform/details/runtime-container-detail/terminal/container-terminal-section.tsx`
- `features/platform/details/runtime-image-detail.tsx`
- `features/platform/details/runtime-network-detail.tsx`
- `features/platform/features/features-page.tsx`
- `features/platform/metrics/docker-metrics-dashboard.tsx`
- `features/platform/pages/console-defaults/page-client.tsx`
- `features/platform/pages/docker-overview/page-client.tsx`
- `features/platform/pages/firewall/page-client.tsx`
- `features/platform/pages/firewall/sections/firewall-settings.tsx`
- `features/platform/pages/platform-features/page-entry.tsx`
- `features/platform/pages/platform-overview/page-entry.tsx`
- `features/platform/pages/runtime-container-detail/page-entry.tsx`
- `features/platform/pages/runtime-containers/page-entry.tsx`
- `features/platform/pages/runtime-detail-unavailable.tsx`
- `features/platform/pages/runtime-image-builder/custom-page-entry.tsx`
- `features/platform/pages/runtime-image-builder/dockerfile-monaco-editor.tsx`
- `features/platform/pages/runtime-image-builder/page-entry.tsx`
- `features/platform/pages/runtime-image-builder/sections/gapps-build-configuration.tsx`
- `features/platform/pages/runtime-image-builder/sections/validation-section.tsx`
- `features/platform/pages/runtime-image-builder/ui/build-run-panel.tsx`
- `features/platform/pages/runtime-image-detail/page-entry.tsx`
- `features/platform/pages/runtime-images/page-entry.tsx`
- `features/platform/pages/runtime-network-detail/page-entry.tsx`
- `features/platform/pages/runtime-networks/page-entry.tsx`
- `features/platform/services/docker-operation-limits-dialog.tsx`
- `features/platform/services/docker-operation-limits-section.tsx`
- `features/platform/services/ocr-service-fields.tsx`
- `features/platform/services/service-connection-section.tsx`
- `features/platform/services/service-container-links-status.tsx`
- `features/platform/services/service-settings-page.tsx`
- `features/platform/services/services-page.tsx`

## Authentication, accounts, preferences and administration

- `features/auth/components/auth-flow-backdrop.tsx`
- `features/auth/components/login-card.tsx`
- `features/auth/components/mfa-setup-panel.tsx`
- `features/auth/pages/required-password-change/page-client.tsx`
- `features/settings/activity/activity-events-table.tsx`
- `features/settings/activity/summary/activity-summary.tsx`
- `features/settings/activity/table/activity-events-toolbar.tsx`
- `features/settings/casting/casting-settings-page-client.tsx`
- `features/settings/casting/casting-sidecar-service-section.tsx`
- `features/settings/casting/pages/casting/page-entry.tsx`
- `features/settings/casting/pages/external-adb/allowed-endpoints-section.tsx`
- `features/settings/casting/pages/external-adb/page-client.tsx`
- `features/settings/casting/pages/external-adb/page-entry.tsx`
- `features/settings/general/general-settings-form.tsx`
- `features/settings/general/profile-photo-settings.tsx`
- `features/settings/orchestrator/ai-providers/orchestrator-ai-providers-page-client.tsx`
- `features/settings/orchestrator/ai-providers/provider-billing-issue.tsx`
- `features/settings/orchestrator/ai-providers/provider-dialog.tsx`
- `features/settings/orchestrator/ai-providers/provider-model-download.tsx`
- `features/settings/orchestrator/ai-providers/provider-models-grid.tsx`
- `features/settings/orchestrator/ai-providers/providers-grid.tsx`
- `features/settings/orchestrator/android-rendering-section.tsx`
- `features/settings/orchestrator/pages/ai-provider-detail/page-entry.tsx`
- `features/settings/orchestrator/pages/ai-providers-list/page-entry.tsx`
- `features/settings/orchestrator/pages/platform-runtime/page-client.tsx`
- `features/settings/orchestrator/platform-runtime-form.tsx`
- `features/settings/orchestrator/platform-runtime-maintenance-section.tsx`
- `features/settings/orchestrator/platform-runtime-unavailable.tsx`
- `features/settings/scheduled-tasks/pages/platform-scheduler/page-entry.tsx`
- `features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-last-run.tsx`
- `features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table.tsx`
- `features/settings/security/ui/account-api-tokens.tsx`
- `features/settings/security/ui/account-mfa-settings.tsx`
- `features/settings/security/ui/account-password-settings.tsx`
- `features/settings/security/ui/account-sessions-section.tsx`
- `features/settings/system/managed-container-details-table.tsx`
- `features/settings/system/system-resources-content.tsx`
- `features/settings/system/system-resources-page.tsx`
- `features/settings/users/components/create-group-dialog.tsx`
- `features/settings/users/components/create-user-dialog.tsx`
- `features/settings/users/components/groups-section.tsx`
- `features/settings/users/components/password-policy-dialog.tsx`
- `features/settings/users/components/users-grid.tsx`
- `features/settings/users/group-edit-page.tsx`
- `features/settings/users/pages/group-detail/page-entry.tsx`
- `features/settings/users/pages/user-detail/page-entry.tsx`
- `features/settings/users/user-edit-page.tsx`
- `features/settings/users/users-settings.tsx`

## Route boundaries, missing resources and access

- `app/(protected)/(standard)/error.tsx`
- `app/(protected)/(standard)/not-found.tsx`
- `app/(protected)/viewer/error.tsx`

## Shared page, panel, grid, field, dialog and toast feedback

- `components/ui/badge.tsx`
- `components/ui/button.tsx`
- `components/ui/confirm-mutation-dialog.tsx`
- `components/ui/context-menu.tsx`
- `components/ui/copy-button.tsx`
- `components/ui/field-validation.tsx`
- `components/ui/form-field.tsx`
- `components/ui/section.tsx`
- `components/ui/surface.tsx`
- `components/ui/toast.tsx`
- `server/orchestrator/orchestrator-page-boundary.tsx`
- `shared/ui/ai/ai-health-indicator.tsx`
- `shared/ui/ai/ai-prompt-composer.tsx`
- `shared/ui/app-icon/app-status-indicator.tsx`
- `shared/ui/application-profile/application-profile-select.tsx`
- `shared/ui/automation/automation-run-live-events.tsx`
- `shared/ui/automation/automation-run-status-badge.tsx`
- `shared/ui/code-editor-surface.tsx`
- `shared/ui/data-grid/data-grid-empty-state.tsx`
- `shared/ui/page/editable-title.tsx`
- `shared/ui/page/page-load-failure.tsx`
- `shared/ui/page/platform-route-unavailable.tsx`
- `shared/ui/platform/host-resource-total.tsx`
- `shared/ui/platform/service-detail-layout.tsx`
- `shared/ui/platform/service-health-notice.tsx`
- `shared/ui/runtime-image/runtime-image-picker.tsx`
- `shared/ui/state-illustration.tsx`
- `shared/ui/state-view.tsx`
- `shared/ui/user-avatar/user-avatar-input.tsx`

