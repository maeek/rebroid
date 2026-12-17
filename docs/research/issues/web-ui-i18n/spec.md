# Web UI internationalization (English and Polish)

Status: resolved

Background research and the library comparison are in `docs/research/i18n-plan.md`. If the two disagree, this spec wins.

## Problem Statement

Every screen of the Rebroid web UI is in English. The copy is written inline in about 950 components, and dates and numbers are formatted inconsistently (some use the browser's locale, some are pinned to `en`/`en-US`). Polish-speaking operators and users cannot use the app in their language. An administrator cannot choose a language for the instance or its new users. Nothing tells a user whose browser is in Polish that a Polish UI is available.

## Solution

The web UI ships in English and Polish.

- Each user has a language and can change it in Preferences.
- Each instance has a default language, set by an administrator. New users start with it.
- The language is never part of the URL. Links, bookmarks and deep links work the same in every language.
- If a user has never chosen a language and their browser prefers a language Rebroid offers that differs from theirs, the app offers once, in that language, to switch.
- The login page has a small language picker.
- All UI text is translated, along with dates, times, relative times, numbers, plurals, activity-log labels, and labels for items the backend defines (workflow nodes, automation catalog entries, states). Messages that come from the orchestrator and other backend services are shown as received, in English. Backend data, API responses and exports are never translated.

## User Stories

1. As a Polish-speaking user, I want to switch the whole web UI to Polish, so that I can use Rebroid in my own language.
2. As a user, I want my language choice saved on my account, so that I get the same language on every device and browser.
3. As a user, I want to change my language in Preferences with an immediate-save select, like my other appearance preferences, so that the change takes effect without a separate Save step.
4. As a user, I want the UI to switch language immediately after I change it, without signing out or losing my place, so that the change is painless.
5. As a user with several Rebroid tabs open, I want the other tabs to pick up my new language on their next navigation, so that I don't end up with mixed languages for long.
6. As a user, I want the language to stay out of the URL, so that links I share open correctly for colleagues who use a different language.
7. As a user, I want links and bookmarks from before this change to keep working unchanged, so that nothing breaks for me.
8. As an administrator, I want to set a default language for the instance in the general settings, so that new accounts start in the language most of my users speak.
9. As an administrator, I want new users to start with the instance default language, whichever way they are created, so that I don't have to set it for each person.
10. As an administrator, I want to choose a new user's language in the create-user dialog, with the instance default preselected, so that I can make an exception for one person.
11. As an administrator, I want changing the instance default to leave existing users' languages alone, so that I don't change anyone's UI without their knowledge.
12. As an administrator who sets a language for someone else, I want that user to still get the browser language suggestion, so that they can correct my guess.
13. As an existing user when this feature ships, I want my language to start as the instance default (English), so that my UI does not change unexpectedly.
14. As a user whose browser prefers Polish while my account is in English and I've never chosen a language, I want a one-time offer to switch to Polish, so that I find out Polish is available.
15. As that user, I want the offer written in Polish, so that I understand it even if I struggle with English.
16. As that user, I want to accept the offer with one click, so that switching is effortless.
17. As that user, I want "Keep English" to stop the offer for good on all my devices, so that I'm not asked again.
18. As that user, I want closing the offer without answering to stop it in this browser only, so that a quick close is not a permanent decision.
19. As a user who has already chosen a language myself, I never want to see the browser language suggestion, so that my choice is respected.
20. As a user whose browser prefers a language Rebroid doesn't offer, I want no suggestion, so that I'm not offered something that doesn't exist.
21. As a user whose browser lists several languages, I want the suggestion to use the first one Rebroid offers, so that it follows my real preference order.
22. As a user whose browser prefers a regional variant such as `pl-PL`, I want it treated as Polish, so that the regional code doesn't stop the match.
23. As a user watching a device in the full-screen viewer, I don't want the suggestion to cover the device, so that my session isn't interrupted. It can wait until I'm back in the main app.
24. As a user in the forced-password-change flow, I don't want the suggestion, so that the flow stays focused.
25. As a user on the login page, I want to see the language I last used in this browser, so that I recognise the page.
26. As a visitor on the login page, I want a small language picker, so that I can read the sign-in screen in my language before I have an account session.
27. As a user who signs in after picking a language on the login page, I want my saved account language to apply, so that one account always gets the same language.
28. As a Polish user, I want dates and times formatted the Polish way (day order, month names, 24-hour clock), so that they read naturally.
29. As a Polish user, I want numbers grouped and with decimals the Polish way, so that counts and sizes read naturally.
30. As a Polish user, I want relative times such as "5 minutes ago" in Polish, so that activity lists read naturally.
31. As a Polish user, I want counts to use the correct Polish plural form (one, few, many, other), so that "2 urządzenia" and "5 urządzeń" are both correct.
32. As a user, I want byte sizes and durations formatted for my language with units such as MB unchanged, so that they are both readable and technically familiar.
33. As a user, I want times shown in my browser's time zone in every language, so that switching language never changes the times shown.
34. As a user, I want the page and tab titles in my language, so that browser tabs and history are readable.
35. As a screen-reader user, I want `aria-label`s, `title` tooltips and other accessible names translated, so that assistive technology speaks my language.
36. As a screen-reader user, I want the document's `lang` attribute to match the UI language, so that my screen reader uses the right pronunciation.
37. As a user, I want placeholders, empty states, loading text, confirmation dialogs, drawers and toasts translated, so that no part of the UI stays in English.
38. As a user, I want form validation messages from the UI in my language, so that I understand what to fix.
39. As a user, I want a translated first line on every failure, based on what kind of failure it is (not found, conflict, not allowed, service unavailable, …), so that I understand what went wrong.
40. As a user, I want the orchestrator's original message and the request reference kept under that line, in English, so that an administrator or a bug report gets the exact upstream text.
41. As a user, I want messages written by the web app itself (sign-in errors, validation, limits) translated where a translation exists, so that the most common errors are in my language.
42. As an administrator reading the activity log, I want action, category, resource and outcome labels in my language, so that the log is readable.
43. As an administrator, I want activity-log CSV exports to keep raw, language-neutral codes and ISO dates, so that exports stay machine-readable and comparable across users.
44. As an administrator, I want new or unknown activity actions to fall back to a readable English label, so that the log never shows blank cells.
45. As a user building workflows or automations, I want node, catalog and state labels from the backend shown in my language when a translation exists, so that the builder reads naturally.
46. As a user, I want backend-defined labels without a translation to show the backend's own label, so that new items are never blank.
47. As a user, I want device, app, workflow and gateway names, logs, terminal output and AI conversations shown exactly as entered or produced, so that my content is never altered.
48. As a user on a phone, I want translated text to fit the mobile layouts (bottom drawers, grids, badges), so that longer Polish text doesn't break the UI.
49. As a developer, I want a type error when I use a message key that doesn't exist, so that typos are caught before review.
50. As a developer, I want CI to fail when an English key is missing or a Polish key is missing, so that untranslated text cannot ship.
51. As a developer, I want a lint rule that rejects hard-coded text in converted feature folders, so that new English-only copy cannot creep back in.
52. As a developer, I want a pseudo-locale in development that stretches and accents every string, so that I can spot untranslated text and truncation quickly.
53. As a developer, I want component tests to keep rendering in English by default, so that existing tests keep working without rewriting assertions.
54. As a developer, I want messages organised in one namespace per feature plus shared `common` and `errors` namespaces, so that I can find and review the copy for the area I'm changing.
55. As a translator, I want messages as plain ICU-format JSON in the repository, with keys that describe purpose rather than the English text, so that translations can be reviewed in pull requests and rewording English doesn't invalidate them.
56. As an operator upgrading an existing instance, I want the database migrations to backfill a language for every existing user and an instance default, so that the upgrade needs no manual steps.
57. As an operator restoring a backup from before this feature, I want the restore to migrate cleanly and land everyone on the default language, so that backups stay usable.

## Implementation Decisions

### Library and approach

- Use **next-intl 4** (added through the shared workspace catalog) in the web app only, without its i18n routing. The orchestrator, sidecars and other apps are unchanged.
- No locale URL segment, prefix, redirect, query parameter or proxy rewrite. The existing proxy and edge routing stay as they are.
- Messages use explicit, hand-written, namespaced keys. Do not use next-intl's experimental automatic extraction (`useExtracted`).
- Translate in Server Components where possible and pass strings down. Client Components use the client provider's hooks. To start, the root client provider gets all messages for the active locale. Measure the payload after the shell and two features are converted, and split by namespace per route layout only if it exceeds roughly 50 KB gzipped.
- Message format: ICU MessageFormat, used for plurals, select and rich text (with components such as links). Do not build sentences by joining fragments in JSX. ICU plurals replace the English-only count-label helper.

### Locales module

- A small shared module owns the supported locale list (`en`, `pl`, with `en` as the source and final fallback), the `isSupportedLocale` guard, and a pure **locale policy**:
  - `resolveRequestLocale({ userLocale, cookieLocale, instanceDefault })`: a signed-in user's locale wins. Otherwise the cookie, then the instance default, then `en`. Unsupported values are skipped.
  - `matchBrowserLocale(browserLanguages, supported)` returns the first browser language whose base language (via `Intl.Locale`) is supported, or nothing.
  - `shouldSuggestLocale({ signedIn, inForcedPasswordChange, localeSource, currentLocale, browserMatch, dismissed, onFullScreenPage })`.
- The next-intl request config calls the policy with the session user's locale, the `rebroid-locale` cookie and the stored instance default. It returns the locale, the merged messages, the time zone and the shared named formats.
- The root layout sets `<html lang>` to the active locale. `dir` stays `ltr` because both locales are left-to-right.

### Schema and persistence (web DB only)

- One new migration for the users table: `locale` (text, not null, backfilled with `en`) and `locale_source` (`'default' | 'user'`, not null, backfilled with `'default'`). Committed migrations are not edited.
- One new migration step for the stored web settings: `defaultLocale` (default `en`), with stored values clamped to the supported list on read, as the store already does for its other fields.
- Old-release database fixtures must keep migrating (v0.7.0+ upgrade floor).
- Backups restored from before the feature go through the same migrations.

### User model, session and services

- `locale` and `localeSource` join the user model and the session user, the same way the user's accent color does today, so the request config can read them without an extra query.
- The user service:
  - On every user-creation path (admin create, initial setup, bulk and any public-API creation), sets `locale` to the creator's explicit choice if given, otherwise the instance default, and `localeSource` to `'default'`.
  - When the user changes their own profile language, sets `localeSource` to `'user'`.
  - When an administrator updates another user's language, leaves `localeSource` unchanged (`'default'` stays `'default'`).
  - Provides a "keep current language" operation that sets `localeSource` to `'user'` without changing `locale`.
- Server Actions, following the accent-color action's pattern (`runSafeAction`, `getCurrentUser`, validation through a `PublicActionError` with a message key, layout revalidation):
  - Update own language. Also writes the `rebroid-locale` cookie.
  - Keep current language (suggestion answer).
  - Set the login-page language. Unauthenticated, writes only the cookie, accepts only supported locales.
  - The existing create-user and update-user actions and the web-settings update action gain the `locale` / `defaultLocale` field, validated against the supported list.
- Sign-in writes the `rebroid-locale` cookie from the user's stored locale.
- The public API's user directory may expose `locale`. It is not required.

### UI surfaces

- **Preferences → General:** a "Language" immediate-save select (English / Polski, each written in its own language). After saving it refreshes the router.
- **Settings → General (administrators):** a "Default language" setting, laid out to the existing settings-page conventions (full-width column, heading above the panel).
- **Create-user dialog:** a language select with the instance default preselected. The edit-user dialog shows the same select.
- **Login page:** a compact language select in the footer that only sets the cookie and reloads. Hidden once signed in.
- **Browser language suggestion:** a client component mounted in the protected shell. After mount it reads `navigator.languages` and evaluates `shouldSuggestLocale`.
  - It shows one standard toast with two actions. The text and the switch button are in the suggested language ("Ta aplikacja jest dostępna po polsku." / **Przełącz na polski**), and the keep button is in the current language (**Keep English**).
  - Only a small `localeSuggestion` namespace is sent to the client for every supported locale.
  - Switch calls the update-own-language action. Keep calls keep-current-language. Closing writes `rebroid:locale-suggestion:<userId>:<locale>` to `localStorage`.
  - It doesn't show on the viewer or other full-screen device pages, or during forced password change. It shows at most once per page load and never stacks with an error toast.
- Standard components (Notice, Dialog on desktop, Drawer on mobile, existing toasts) are reused. No new banner styles.

### Formatting

- Shared named formats (short and exact date-time, time, integer, compact number, percent) are defined once and used through next-intl's server and client formatters.
- The existing formatting helpers (relative time, bytes, durations, the general `format` helpers and the count-label helper) take the active formatter or locale instead of hard-coded `en`, or are replaced by the formatter and ICU plurals.
- The roughly 97 direct `toLocaleString` / `new Intl.*` calls move to the formatters.
- The time zone is the browser's (reported by a cookie set on the client), falling back to the server's, so server and client render the same output.
- CSV exports and export file names stay locale-neutral (ISO 8601, unformatted numbers, raw codes).

### Errors

- `errors.<OperationErrorCode>` messages give the translated lead line for every failure. The failure helpers (display message and toast fields) take a translator and return a translated title plus the raw message as detail, with the request reference and error code as today.
- The "could not reach the server" and "no details" fallbacks become messages.
- `PublicActionError` and `ActionError` gain optional `messageKey` and `messageValues`. The client translates the key when present and otherwise shows `message` as an untranslated detail. Convert auth, validation and limit messages first. The rest can be converted gradually.
- Orchestrator and upstream messages are never translated or rewritten.
- Zod: client forms install a locale-aware error map so the default issue messages come out in the active language. Server-validated field errors keep their current shape.

### Backend-defined labels

- Activity log: the action-label map and the code-splitting label generator are replaced by `audit.action.<code>` / `audit.value.<code>` messages. The current generated English label remains the fallback for codes without a message.
- Workflow nodes, automation catalog entries, states and other orchestrator enums: the UI looks up `catalog.<kind>.<id>` and falls back to the label the backend sent. The backend is never asked for a locale, and stored data is never translated.

### Messages layout

- One JSON file per namespace per locale: one namespace per feature folder plus `common`, `errors`, `audit`, `catalog` and `localeSuggestion`. The request config merges them.
- A missing Polish key falls back to English. In development it also logs the key. In production it is silent.
- Keys look like `feature.area.purpose` and describe purpose, not the English text.
- The `AppConfig` type augmentation gives typed keys, typed formats and the typed `Locale` union. Typed ICU arguments through `createMessagesDeclaration` are turned on but treated as experimental (the generated declaration file is git-ignored).

### Rollout (each phase is shippable)

1. **Foundation:** library, request config, locales module and policy, formats, types, migrations, user and settings fields, Preferences / General / create-user / login selects, cookie handling, browser suggestion, `lang` attribute, test provider, key check, lint rule scaffold, pseudo-locale, `common`, `errors` and `localeSuggestion` namespaces.
2. **Shell and shared UI:** navigation, header, search, notifications, toasts, confirm dialogs, empty, loading and error states, auth and forced-password-change screens, document titles, formatting helpers.
3. **Features, one per change, each turning on the lint rule for its folder:** applications and devices, automations and workflows (including catalog labels), platform and runtime, each settings section (including the activity log), help, shortcuts. These are independent once phase 2 has landed.
4. **Errors:** lead lines, message keys on the most frequent web-authored errors, Zod error map.
5. **Polish completion:** fill and review every `pl` namespace in the running app, then make the missing-Polish-key check blocking.

## Testing Decisions

A good test exercises behaviour a user or caller can observe: rendered text, the chosen locale, the stored user fields, a returned `ActionResult`. It does not check which hook was called, the shape of the merged message object, or internal helper calls. Tests assert on English by default. Only tests about language behaviour switch locale.

Seams, highest first. Existing seams are preferred:

- **Rendered UI (existing seam).** Component tests through Testing Library, with the shared test setup wrapping every render in the i18n provider with English messages. Covers: the language selects, the browser-suggestion toast's three outcomes (switch, keep, close) with `navigator.languages` stubbed, the login-page picker, the failure display (translated lead line plus raw detail and reference), activity-log labels with fallback, and catalog labels with fallback. Prior art: the existing feature `*.spec.tsx` tests, such as the activity events table spec and hook specs like the immediate-save spec.
- **User and settings services (existing seam).** Service and store tests against the test database. Covers: new users get the instance default and `localeSource 'default'`; an explicit creator choice wins; a self-change sets `'user'`; an admin change keeps `'default'`; keep-current sets `'user'` without changing `locale`; invalid locales are rejected; stored `defaultLocale` is clamped. Prior art: the user service and user model specs, and the web-settings store spec.
- **Locale policy (one new pure seam).** Table-driven unit tests for `resolveRequestLocale`, `matchBrowserLocale` (regional variants, order, unsupported languages, same as current) and `shouldSuggestLocale` (every exclusion). This is the only new seam. It exists because the request config and the suggestion component would otherwise each need a full Next.js request or browser to test these rules. Prior art: pure-helper specs such as the relative-time and plural specs.
- **Migrations (existing seam).** The existing migration and old-release fixture tests must pass with the new migrations, and they check the backfilled values.
- **Formatting helpers (existing seam).** The existing format-bytes, format-duration, relative-time and plural specs are updated to cover both `en` and `pl` output, including the Polish `few` and `many` plural forms.
- **End to end (existing seam, one smoke test).** A Playwright test through the skeleton-contract route or a seeded dev server that switches the language in Preferences and checks the shell, a grid and a dialog render in Polish with an unchanged URL. Prior art: the account-preferences e2e spec.
- **Static checks.** `tsc` catches unknown keys. The key-check script catches keys missing from English (blocking) and from Polish (warning until phase 5). The lint rule catches hard-coded copy in converted folders.

## Out of Scope

- Languages other than English and Polish, and right-to-left support.
- Any language in URLs, locale-prefixed routing, or SEO handling of languages.
- Translating orchestrator, sidecar, Docker, ADB or firewall-agent messages, logs, terminal or container output, AI prompts and replies, or user-entered names and content.
- Translating stored data, API responses, the public API, Swagger UI, CSV exports, the orchestrator itself or its contracts.
- Making the backend aware of the user's locale.
- `README.md`, `docs/` and the in-repo developer documentation.
- The display sidecar's standalone viewer page.
- A hosted translation-management tool (for example Weblate). Revisit if more languages are added.
- Automatic language switching from the browser language. The browser only triggers the one-time suggestion.

## Further Notes

- Both locales are LTR. New CSS should still prefer logical properties so a later RTL locale is cheaper.
- Polish text runs roughly 20–35% longer than English. The pseudo-locale and the phase 5 in-app review should focus on data grids, badges, mobile drawers, the navigation rail and the viewer controls.
- Run the web workspace check for each phase, and run the root check for the phase that touches the shared catalog.
- The user tests in Firefox, so check the language select, toast and login picker there as well as in Chromium.

## Comments

Implemented on integration branch feat/web-i18n (tip 2f01fa00). All tickets 01–17 resolved. Code review findings fixed except the migration finding (user decision: extend the unreleased schema version 10 step; local DBs already at v10 must be reset). Final check: typecheck, lint, i18n check pass; vitest 3089/3089 after the last spec fix (one file re-run). Playwright smoke test e2e/language-switch.spec.ts written but not run.
