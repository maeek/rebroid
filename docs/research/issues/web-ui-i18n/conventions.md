# Web i18n conventions

How-to for the tickets after 01-foundation. The spec wins if they disagree.

## Where things live (`apps/web/src/i18n/`)

- `locales.ts`: `locales` (`en`, `pl`), `Locale`, `isSupportedLocale`, `sourceLocale`, cookie names (`rebroid-locale`, `rebroid-time-zone`), `pseudoLocale` (`en-XA`).
- `locale-policy.ts`: pure `resolveRequestLocale`, `matchBrowserLocale`, `shouldSuggestLocale` (table-driven spec beside it).
- `request.ts`: next-intl request config. Locale from the policy, merged messages, time zone (cookie, else server), shared `formats`. Ticket 02 adds the session user's locale and the instance default here.
- `formats.ts`: named formats. `dateTime`: `short`, `exact`, `time`. `number`: `integer`, `compact`, `percent`.
- `load-messages.ts`: `loadMessages(locale, { pseudo })`. Missing translations fall back to English (logged once per key in development).
- `time-zone-cookie.tsx`: client component in the root layout that writes the browser zone cookie.
- `messages/<locale>/<namespace>.json` plus `messages/<locale>/index.ts`.
- `src/types/next-intl.d.ts`: `AppConfig` (Locale, Messages, Formats). Unknown keys and unknown format names fail `tsc`.

## Namespaces and keys

- One namespace per feature folder (`devices`, `automations`, `settingsUsers`, ...) plus shared `common`, `errors`, `audit`, `catalog`, `localeSuggestion`. Namespace names are camelCase (they are file names and JS identifiers).
- Keys describe purpose, not the English text: `devices.list.emptyTitle`, not `devices.noDevicesYet`. Nest by area: `<namespace>.<area>.<purpose>`.
- `errors.<OperationErrorCode>` keys use the code verbatim (`errors.not_found`), plus `errors.unreachable` and `errors.noDetails`.
- Reuse `common` only for genuinely generic copy (Cancel, Save, Close, Copy). Feature-specific wording stays in the feature namespace even if the English matches.
- Never translate user content, orchestrator messages, logs or backend data. Show them as received.

## Adding a namespace

1. Create `messages/en/<ns>.json` and `messages/pl/<ns>.json`.
2. Add one line to each `messages/<locale>/index.ts`: `export { default as <ns> } from './<ns>.json'`.
3. Run `pnpm --filter rebroid-web i18n:check` (also part of `lint`).

next.config picks the English JSON files up for `createMessagesDeclaration` automatically. The generated `*.d.json.ts` files are git-ignored (and ESLint-ignored) and appear after `next dev` or `next build`; `tsc` works without them (ICU arguments are then untyped).

## Server vs client

- Server Components (preferred): `const t = await getTranslations('devices')`, `const format = await getFormatter()` from `next-intl/server`. Translate on the server and pass strings down as props where practical.
- Metadata: `generateMetadata` with `getTranslations`.
- Client Components: `useTranslations('devices')`, `useFormatter()`, `useLocale()` from `next-intl`. The root layout's `NextIntlClientProvider` gives every client component all messages for the active locale.
- Server Actions: prefer returning a `messageKey` the client translates (see the errors ticket).
- Do not import `request.ts` or `load-messages.ts` from feature code.

## Formatting

- Dates: `format.dateTime(date, 'short' | 'exact' | 'time')`. Relative: `format.relativeTime(date, now)`.
- Numbers: `format.number(n, 'integer' | 'compact' | 'percent')`. Units such as MB stay literal in the message: `"{size} MB"` with a pre-formatted `size`.
- Never call `toLocaleString` / `new Intl.*` with a hard-coded or omitted locale in UI code. The time zone comes from the provider; do not pass `timeZone` yourself.
- CSV exports and file names stay locale-neutral (ISO 8601, raw numbers and codes).

## Plurals, select and rich text

- ICU plurals, never `countLabel` or string joins: `"{count, plural, one {# device} other {# devices}}"`.
- Polish needs `one`, `few`, `many` and `other`:
  `"{count, plural, one {# urządzenie} few {# urządzenia} many {# urządzeń} other {# urządzenia}}"`
  (1 urządzenie, 2–4 urządzenia, 5–21 urządzeń, 1,5 urządzenia). Add `=0 {...}` for a dedicated zero message.
- Select: `"{state, select, running {Running} stopped {Stopped} other {{state}}}"`.
- Rich text: `t.rich('help.docsLink', { link: chunks => <Link href='/help'>{chunks}</Link> })` with `"Read <link>the guide</link>."`. Never build a sentence from fragments in JSX.

## Tests

- Every `render` / `renderHook` from `@testing-library/react` in the client project is already wrapped in the provider with English messages and `UTC` (see `src/setup-tests.tsx`). Existing English assertions keep working.
- Another language: `renderWithLocale(ui, 'pl', options?)` from `@/test/i18n` (a caller `wrapper` is kept). Example: `src/components/ui/copy-button.spec.tsx`.
- Only tests about language behaviour switch locale. Assert on rendered text, not on message objects or hook calls.
- Server-project specs (`src/app`, `src/server`) do not get the provider.

## Lint and checks

- `.eslintrc.js` has `translatedFolders` (initially empty). When a feature ticket finishes converting a folder, add it, e.g. `'src/features/help'`. That enables `react/jsx-no-literals` and a rule rejecting literal `aria-label`, `aria-description`, `title`, `placeholder`, `alt`, `label` and `description` text in that folder's `.tsx` files (specs excluded).
- `i18n:check` (run by `lint`): a key or namespace present only in a translation, or an index out of step with its JSON files, fails; a key missing from Polish warns. Phase 5 switches it to `--strict`.
- Pseudo-locale: in development, set the cookie `rebroid-locale=en-XA` and reload. Every message renders accented, about a third longer and in brackets; text without brackets is hard-coded. `<html lang>` stays `en`.
