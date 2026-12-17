# 15 App routes, help and shortcuts

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `src/app` (pages, layouts, loading, not-found, generateMetadata), `features/help`, `features/shortcuts`, and any other folder not owned by another ticket.
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at 76f5f1c0. DataGridWorkspace now takes a typed scope key (sharedUi). Leftovers: features/shortcuts/workflow-shortcuts.tsx server fallbackMessage strings and app/api route messages English; shortcuts-preview sample data.
