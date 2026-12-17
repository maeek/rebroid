# 10 Automations pages

Status: resolved
Blocked by: 01, 05

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 3; Scope of what is and isn't translated). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- `features/automations` except `automations-page/` (pages, step-trial, rest).
- Translate every user-visible string (JSX text, aria-label, title, placeholder, toasts, dialogs, document titles) into its feature namespace, en + pl; move direct toLocaleString/Intl calls to the formatters; use ICU plurals.
- Never translate user content, orchestrator messages, logs or stored data.
- Add the folder(s) to the jsx-no-literals list; keep existing tests passing (they assert English).

## Comments

Merged into feat/web-i18n at d7d7c899 (fast-forward). Leftovers handed to ticket 09: deliveryStatusLabels/webhookStatus deprecated, use useDeliveryStatusLabel/webhookState/useWebhookStateLabel; workflowRunStepLabel, automationActionPresentation, AutomationPageUnavailable still English.
