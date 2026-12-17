# 17 Language submenu in the account menu

Status: resolved
Blocked by: 16

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (UI surfaces; user stories 1–5). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope

- Add a "Language" item to the account menu (shell navigation controls), placed with Theme, built the same way as the Theme item: the current language shown on the right in its own name (English / Polski), opening a submenu with one radio item per supported locale (`localeNames`, each with its `lang`).
- Choosing a language calls `updateCurrentLocaleAction` (same as the Preferences select), then refreshes the router; on failure revert and show the standard failure toast (`useFailureText`).
- Follow whatever the Theme picker does on mobile (desktop menu vs mobile drawer) so both surfaces get it.
- en + pl keys in the `shell` namespace; reuse `common.language.label`.
- Component test for choosing a language (written, not run: the coordinator runs tests at the end).

## Comments

Merged into feat/web-i18n at 99043ef1.
