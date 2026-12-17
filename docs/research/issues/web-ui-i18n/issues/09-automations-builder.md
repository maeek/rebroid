# 09 Automations builder and catalog labels

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `features/automations/automations-page`, plus backend-defined labels: workflow nodes, automation catalog entries, states looked up as `catalog.<kind>.<id>` with fallback to the backend label (spec: Backend-defined labels).
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at 4d29fc39. Translated step labels via useWorkflowStepLabel in src/i18n/catalog.ts; workflowRunStepLabel stays as English fallback with callers in applications (app-workflow-run-summary.tsx) and step-trial/recorded-steps.ts to switch in 16.
