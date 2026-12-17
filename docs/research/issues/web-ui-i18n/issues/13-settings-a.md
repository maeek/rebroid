# 13 Settings: activity, users, security

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `features/settings/activity` (including audit labels as `audit.action.<code>` / `audit.value.<code>` with the current English label as fallback, exports stay raw), `features/settings/users`, `features/settings/security`.
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at 0833869c. Leftovers: platform-activity.tsx:191 and platform/pages/logging/page-client.tsx:97 literal "Audit log" heading (platform tickets/16); preview fixture strings left English.
