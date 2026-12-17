# 07 Applications (excluding viewer)

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `features/applications` except `viewer/`.
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at 435f0fde. Leftovers for 16: server/search/workspace-search.ts English details and "APK library" area; shared/model/applications/add-device-action.ts labels; external-viewer-stream.ts fallback surface names; upload-apk-with-feedback.ts / apks/upload.ts English defaults; workflowRunStepLabel caller app-workflow-run-summary.tsx (from 09).
