# 06 Error lead lines, message keys and Zod

Status: resolved
Blocked by: 01

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Errors; user stories 38–41). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- Failure helpers (display message, toast fields) return a translated `errors.<code>` title plus the raw message as detail, keeping request reference and code; update callers.
- Optional `messageKey`/`messageValues` on PublicActionError and ActionError, carried through runSafeAction; client translates when present.
- Convert auth, validation and limit PublicActionError sites to message keys (en + pl). Orchestrator/upstream messages are never translated.
- Locale-aware Zod error map installed for client forms.
- Tests at the rendered-UI and action-result seams.

## Comments

Merged into feat/web-i18n at baf8b504.
API for feature tickets: client `useFailureText()` from @/hooks/use-failure-text (.message, .toast(title, error, options), .toastFields, .describe); pure helpers in @/lib/error-utils take the translator first; toastFailure(t, title, error, options); bulk helpers take a FailureText first; server `new PublicActionError(english, { code, messageKey, messageValues })`. Still English for feature tickets: caller fallback strings, bulk count text, orchestrator-error catalog replacements in orchestrator-error.ts.
