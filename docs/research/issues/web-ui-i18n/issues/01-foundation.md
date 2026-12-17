# 01 i18n foundation

Status: resolved
Blocked by: none

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Implementation Decisions: Library and approach, Locales module, Formatting, Messages layout; Testing Decisions).

## Scope
- Add next-intl 4 through the workspace catalog; wire the plugin into the web next.config without locale routing; verify `next build --webpack` and standalone output still work.
- Locales module: supported list (en, pl), guard, and the pure policy functions `resolveRequestLocale`, `matchBrowserLocale`, `shouldSuggestLocale` with table-driven tests.
- Request config: for now read the cookie `rebroid-locale` and fall back to `en` (ticket 02 adds the user locale and instance default). Returns locale, merged messages, time zone (browser-zone cookie, else server), shared named formats.
- Messages layout: one JSON per namespace per locale, merged by a per-locale index so adding a namespace is a one-line change. Seed `common`, `errors` (one key per OperationErrorCode plus the two fallbacks), `localeSuggestion`, with en and pl.
- Root layout: `NextIntlClientProvider`, `<html lang>` from the active locale.
- AppConfig typing (Locale, Messages, Formats); createMessagesDeclaration enabled, generated file git-ignored.
- Test setup wraps renders in the provider with en messages; expose a helper to render in another locale.
- Key-check script (missing en keys blocking, missing pl keys warning) wired into the web check; dev-only pseudo-locale `en-XA`; ESLint `react/jsx-no-literals` scaffold enabled only for an explicit, initially empty folder list.
- Write /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md: a short how-to for later tickets (namespaces, keys, server vs client usage, formatters, plurals incl. Polish few/many, rich text, test helpers, lint folder list, how to add a namespace). Keep it under ~120 lines.

## Done when
Web check passes; one existing screen string rendered through `t` works in en and pl; conventions file exists.

## Comments

Merged into feat/web-i18n at 5f6246d2.
