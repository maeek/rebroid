# Web UI internationalization plan

Status: proposal, 2026-12-15. Locales: `en` (source) and `pl`.

## Scope

Translate:

- Everything the web UI renders: pages, the shell, navigation, dialogs, drawers, toasts, empty states, form labels, placeholders, `aria-label`/`title` text, document titles and metadata, and the login and forced-password-change screens.
- Messages that the web app writes itself, such as client validation, `error-utils.ts` fallbacks ("Could not reach the server."), confirmation copy and success toasts.
- Dates, times, relative times, numbers, byte sizes, durations and plurals.
- Audit and activity presentation: action, category, resource and outcome labels, which the UI builds from codes in `shared/model/audit-event-presentation.ts`.
- UI labels for orchestrator-defined items (workflow nodes, automation catalog entries, states, enum values), translated by their stable ID in the UI.

Do not translate:

- Errors and messages from the orchestrator, sidecars, Docker, ADB or the firewall agent. Show them as received, in English.
- Logs, terminal output, and container and service output.
- Backend data. The orchestrator and the web DB keep storing and returning English or neutral values. Translation happens only when the UI renders them, never in stored data, API responses or exports.
- User content: device, app, workflow and gateway names, and AI prompts and replies.
- `README.md`, `docs/`, the public API and Swagger UI, and the orchestrator itself.
- The display sidecar's viewer page (`apps/display-sidecar/.../viewer/index.html`). Do it later only if it has visible text.

When a translated UI string wraps an untranslated upstream message, keep both: a translated lead line and the raw message as its detail. For example, "Couldn't start the device." followed by the orchestrator text.

## Current state

- Next.js 16 App Router, React 19 with the React Compiler, webpack build (`next build --webpack`). There is no `[locale]` segment, and the whole app is behind authentication.
- About 950 non-test `.tsx` files, with English written inline in JSX. No i18n library is installed.
- About 97 direct `toLocaleString`/`Intl.*` calls, which mix `undefined`, `'en'` and `'en-US'`. Helpers in `src/lib`: `relative-time.ts` (hard-coded `'en'`), `plural.ts` (`countLabel` with an English `s` plural, about 22 callers), `format-bytes.ts`, `format-duration.ts` and `format.ts`.
- Server Actions return `ActionResult` with `error.code` (`OperationErrorCode`) plus `message`. There are about 171 `new PublicActionError(...)` sites, and orchestrator failures pass through with their own codes (`OrchestratorErrorCode`).
- `layout.tsx` hard-codes `<html lang='en' dir='ltr'>`.
- Zod (v4) schemas are shared between client and server and use default English issue messages.

## Library options

| Option | Fit for Rebroid | Notes |
| --- | --- | --- |
| **next-intl 4** (recommended) | Strong | Built for the App Router. Works in Server Components (`getTranslations`, `getFormatter`) and Client Components (`useTranslations`). Supports setups without locale routing, with the locale taken from a cookie or user setting in `i18n/request.ts`. Uses ICU MessageFormat for plurals, select and rich text. Typed keys come from `AppConfig` augmentation, and typed ICU arguments from `createMessagesDeclaration` (experimental). Formats dates, numbers and relative times with the request's locale and time zone, which avoids hydration mismatches. Plugin config only, so it is compatible with webpack. |
| Paraglide JS 2 (inlang) | Good, with more risk | Compiles messages to tree-shakable typed functions, giving the smallest client bundles. Adds a compiler step and a webpack plugin to keep in step with Next.js upgrades. It has fewer App Router examples, and messages are functions rather than React-aware (no rich text with components). |
| Lingui 5/6 | Medium | Macros (`<Trans>`, `t`) with extraction into `.po` files, which suits translators. It needs a Babel or SWC macro plugin alongside the React Compiler Babel plugin, and the SWC plugin is tied to Next's SWC version, which makes upgrades fragile. RSC support needs manual per-request setup. |
| react-i18next / next-i18next 16 | Weak | Client-first. RSC use needs a separate server instance per request. Does not use ICU by default. |
| react-intl (FormatJS) | Weak | Context-based, with no Server Component API. Uses the same ICU format as next-intl, so nothing is lost by choosing next-intl. |
| Intlayer | Not now | Young, and its comparisons are self-published. |

**Choice: next-intl 4 with explicit, namespaced keys.** Do not use `useExtracted`, which generates keys from source text automatically: it is still marked experimental, and generated keys make translations churn whenever the English copy is reworded.

## Design

### Locale resolution

The language is never part of the URL. There is no `[locale]` segment, no locale prefix or redirect, and no `?lang=`. Routes, bookmarks, deep links and the edge routing stay as they are.

Supported locales: `['en', 'pl'] as const` in `src/i18n/locales.ts`.

Settings:

- **Instance default language:** a new `defaultLocale` field in the web settings (Settings → General), editable by admins. Default `en`. It is used when a user is created, by an admin, during initial setup or by any other creation path, as the starting value of that user's `locale`. Changing it later does not change existing users.
- **User language:** a new `locale` column on the users table (`NOT NULL`, backfilled with the instance default). The user changes it under Settings → Account → Language as an immediate-save select. Admins can also set it in the create-user dialog, where the instance default is preselected.

Both settings need their own new migrations in the web DB.

Resolution in `src/i18n/request.ts` (`getRequestConfig`):

1. Signed in: the user's `locale`, read from the session or user record via `getServerAuthSession()`.
2. Not signed in (login, forced-password-change entry and other pre-auth screens): the `rebroid-locale` cookie, written on every sign-in and language change, so the last user of a browser sees their own language on the login page.
3. Otherwise the instance default language.
4. `en` if the stored value is not a supported locale.

`request.ts` also returns `timeZone` (the browser zone stored in a cookie, otherwise the server zone) and the shared `formats`.

`layout.tsx` sets `<html lang={locale}>` (`dir` stays `ltr` because both locales are LTR). Changing the language calls the Server Action, updates the user and the cookie, and runs `router.refresh()`. A session refresh brings other open tabs over on their next navigation.

### Browser language suggestion

The browser language never changes the app's language by itself. Instead, the app may offer to switch once.

When it shows: all of these must hold, checked on the client after the protected shell has mounted:

- The user is signed in and not in the forced-password-change flow.
- The user has never chosen a language themself. A new `locale_source` column (`'default' | 'user'`, in the same migration as `locale`) records this. User creation sets it to `'default'`. Any change the user makes in Settings → Account, or an answer to this suggestion, sets it to `'user'`. An admin setting a language for someone else keeps `'default'`.
- `navigator.languages` matches a supported locale by base language (`pl-PL` → `pl`), using `Intl.Locale(...).language`. Only the first browser language that matches a supported locale counts, so a browser set to `de, pl` suggests Polish.
- The match differs from the user's current `locale`.
- This browser has not dismissed the suggestion for this user and locale (`localStorage` key `rebroid:locale-suggestion:<userId>:<locale>`).
- It is not on the viewer or another full-screen device page. It waits until the user is back in the shell.

How it looks: one standard toast with actions, bottom corner on desktop and above the bottom bar on mobile. It shows once per page load and never stacks with error toasts.

- The text is in the suggested language, with the button in both: "Ta aplikacja jest dostępna po polsku." followed by **Przełącz na polski** and **Keep English**.
- That text comes from a small `localeSuggestion` namespace that is sent to the client for every supported locale. It holds only the suggestion strings, so the other locale's messages are not shipped.
- **Switch** calls the same Server Action as the settings select (it sets `locale` and `locale_source = 'user'`) and refreshes.
- **Keep** sets `locale_source = 'user'` without changing `locale`, so the suggestion never comes back on any device.
- Closing the toast without choosing only writes the `localStorage` key, so this browser doesn't ask again but another browser still may.

Login page: no suggestion toast. Instead it gets a compact language select in its footer (English / Polski) that only writes the `rebroid-locale` cookie. On sign-in, the user's stored `locale` still wins.

Tests: a unit test for the matcher (base-language match, unsupported languages, order, same as current), and a component test for the three outcomes.

### Messages

- `apps/web/messages/<locale>/<namespace>.json`, with one namespace per feature folder (`shell`, `auth`, `applications`, `automations`, `platform`, `settings.users`, …) plus `common` (Save, Cancel, Retry, state names) and `errors`.
- `request.ts` merges the namespace files for the locale. A missing key falls back to `en` through `getMessageFallback`/`onError`, which logs the key in development and stays silent in production.
- Key style: `feature.area.purpose`, for example `applications.stopDialog.title`. Keys describe purpose, not the English text.
- ICU for plurals and variables: `"{count, plural, one {# container} other {# containers}}"`. This replaces `countLabel`.
- Rich text with `t.rich('…', { link: chunks => <Link…>{chunks}</Link> })`. Do not concatenate sentences in JSX.

### Server vs client

- Prefer translating in Server Components and passing strings down as props.
- The root `NextIntlClientProvider` sends all messages to start with. Measure the gzipped payload once a few features are converted. Past about 50 KB, give heavy route layouts their own namespaces with `pick(messages, [...])`.

### Type safety

- `src/i18n/global.d.ts` augments `AppConfig` with `Locale`, `Messages` (typed from the `en` messages) and `Formats`. Unknown keys then fail `tsc`.
- Turn on `createMessagesDeclaration` for typed ICU arguments (`allowArbitraryExtensions` in tsconfig, generated `*.d.json.ts` git-ignored). Because it is experimental, `pnpm typecheck` still catches key errors without it.

### Formatting

- Replace the raw `toLocaleString`/`new Intl.*` calls with `useFormatter()` / `getFormatter()`. Define named formats (`dateTime.short`, `dateTime.exact`, `number.integer`) once in `src/i18n/formats.ts`.
- Rewrite `relative-time.ts`, `format-bytes.ts`, `format-duration.ts` and `plural.ts` to take the formatter or locale, or replace them with `format.relativeTime` and ICU plurals. Keep units such as `KB` and `MB` untranslated.
- CSV exports and audit export file names stay locale-neutral (ISO dates, plain numbers).

### Errors and backend labels

- Map `OperationErrorCode` to `errors.<code>` messages as the translated lead line. `failureToastFields` and `getDisplayErrorMessage` take a `t` and return `{ title: t('errors.<code>'), detail: rawMessage }`.
- Audit and activity labels: replace the `actionLabels` map and the `auditValueLabel` word-splitting with message keys (`audit.action.<code>`, `audit.value.<code>`). Keep the current generated English label as the fallback for codes that have no message yet. CSV exports keep the raw codes.
- Orchestrator-defined labels: the UI looks up `catalog.<kind>.<id>` and falls back to the label the backend sent. The backend is never asked for a locale.
- Messages written by the web server (`PublicActionError`) get an optional `messageKey` and `messageValues`. The client translates the key when present and otherwise shows `message` as an untranslated detail. Convert these gradually, starting with the messages a user sees most often (auth, validation, limits).
- Orchestrator and upstream messages are never translated. They stay as the detail text, together with the request reference.
- Zod: forms map issue codes to messages on the client with `z.config({ customError })`, using the active `t`. Server-side validation that reaches the user returns `fieldErrors` keyed by issue code where it can.

### Testing and guardrails

- `setup-tests.tsx` wraps renders in `NextIntlClientProvider locale="en"` with the `en` messages, so existing assertions on English text keep working.
- A key check in CI (`i18n-check`, or a short script) fails on keys missing from `en`, reports unused keys, and warns on keys missing in other locales.
- ESLint `react/jsx-no-literals` (with an allowlist for symbols such as `·`, `—` and `%`), turned on folder by folder as each feature is converted, so new hard-coded copy cannot return.
- A check that every `en` key has a `pl` key, which fails CI once `pl` is complete.
- A pseudo-locale `en-XA` (accented and lengthened about 35%), generated from `en` in development only. It shows untranslated strings and truncation, which matters for the grids, badges and the mobile drawers.
- Playwright: one smoke test that switches the language and checks the shell, a grid and a dialog.

## Rollout

1. **Foundation.** Add next-intl to the catalog, `i18n/request.ts`, `formats.ts`, the `AppConfig` types, the plugin in `next.config.js` (check `next build --webpack` and the standalone output), the test provider, the key-check script and the pseudo-locale. Add the migrations for the user `locale` and `locale_source` columns and the instance `defaultLocale` setting, the browser language suggestion, the login page language select, the account and General settings, the create-user default and the cookie, `lang`/`dir`, and the `common` and `errors` namespaces.
2. **Shell and shared UI.** Navigation, header, search, notifications, toasts, confirm dialogs, empty, loading and error states, auth screens, `document-title`, and the `src/lib` formatters.
3. **Features, one per PR,** each turning on the lint rule for its folder: applications and devices, automations and workflows, platform and runtime, settings (each section), help, and shortcuts.
4. **Errors.** Error-code lead lines, `messageKey` on the most frequent `PublicActionError`s, and Zod error messages.
5. **Polish.** Translate `pl` as each namespace lands, or in one pass after phase 3, and review it in the app (Polish plurals use `one`, `few`, `many` and `other`, so every plural message needs all four forms). Keep translations as pull-request edits to the JSON files. Revisit a hosted tool such as Weblate only if more languages are added.

Phases 1–2 can go in one PR. Each feature in phase 3 is independent and can run in parallel once phase 2 has landed.

## Decisions

- Locales: English and Polish.
- The language is never in the URL.
- Per-user language, plus an instance default language that new users start with.
- The browser language only drives a one-time suggestion to switch, never an automatic change.
- Audit and activity labels are translated in the UI.
- UI labels for backend-defined items are translated in the UI. Backend data, API responses and orchestrator errors stay untranslated.

## References

- next-intl without i18n routing: https://next-intl.dev/docs/getting-started/app-router/without-i18n-routing
- next-intl TypeScript: https://next-intl.dev/docs/workflows/typescript
- next-intl Server and Client Components: https://next-intl.dev/docs/environments/server-client-components
- `useExtracted` (experimental): https://next-intl.dev/docs/usage/extraction
