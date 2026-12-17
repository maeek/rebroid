# 02 User and instance language persistence

Status: resolved
Blocked by: 01

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Schema and persistence; User model, session and services; Locales module).

## Scope
- Schema: users.locale (not null, default/backfill en) and users.locale_source ('default'|'user', backfill 'default'). **Do not add a new schema version**: we are on dev before 0.8.0, so extend the existing unreleased web migration step (version 10) and `freshWebSchema` instead. The v0.7.0 fixture must still migrate. (User decision; overrides the AGENTS.md new-migration rule for this unreleased step.)
- Web settings: `defaultLocale` (default en), clamped to supported locales on read. Only change the schema if the settings store needs it; same rule as above.
- User model and session user carry locale and localeSource, like accentColor.
- User service: creation paths set locale = explicit choice or instance default, localeSource 'default'; own change sets 'user'; admin change keeps source; keep-current operation sets 'user' only.
- Server Actions: update own language (writes cookie), keep current language, set login-page language (unauthenticated, cookie only, supported locales only); create/update user and web-settings actions accept locale/defaultLocale. Validation errors carry a message key if ticket 06 has landed, otherwise plain message.
- Sign-in writes the `rebroid-locale` cookie. Request config now uses resolveRequestLocale with the session user's locale, cookie and instance default.
- Service/store/migration tests per Testing Decisions.

## Done when
Web check passes; a user whose locale is pl gets `<html lang=pl>` and Polish common strings.

## Comments

Merged into feat/web-i18n at 2d93de2b. Notes: defaultLocale saved via saveDefaultLocaleAction (web-settings actions); ui-settings BFF does not expose defaultLocale; session.user has locale/localeSource; LocaleSource, localeSources, supportedLocaleOr in src/i18n/locales.ts; actions in src/server/users/actions/locale-actions.ts.
