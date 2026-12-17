# 14 Settings: orchestrator, casting, backups, general, scheduled tasks

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `features/settings` except activity, users and security.
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at 8a874652. page-outage-matrix.spec mocks next-intl/server getTranslations. Leftovers: renderDeviceError, aiBillingIssueLabel, aiProviderKindLabel, backupContentsSummary, backupJobProgressText, ScheduleValue/ScheduleEditor text (sent to 15); formatBackupTime fixed UTC; unused labels in viewerPlacementOptions/accentColorPresets; avatar optimizeIconFile English message; Polish wording for casting vs viewer sessions to review in 16.
