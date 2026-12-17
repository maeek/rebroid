# 16 Polish completion, global lint and smoke test

Status: resolved
Blocked by: 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 5; Testing Decisions: end to end, static checks). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- Sweep the whole web src for remaining hard-coded copy; enable jsx-no-literals for all of src (allowlist symbols).
- Make the missing-pl-key check blocking; review pl wording consistency (glossary of recurring terms across namespaces).
- Playwright smoke test: switch language in Preferences, shell + a grid + a dialog render in Polish, URL unchanged.
- Run the full root check.

## Comments

Merged into feat/web-i18n at 66088dd2. Smoke test apps/web/e2e/language-switch.spec.ts written, not run (needs E2E_USERNAME/E2E_PASSWORD). Orchestrator error copy moved to errors.orchestrator.*/errors.external.* — verify in review that raw upstream text is still shown untranslated.
