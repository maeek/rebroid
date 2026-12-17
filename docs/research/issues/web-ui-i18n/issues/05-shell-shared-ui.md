# 05 Shell, shared UI and formatters

Status: resolved
Blocked by: 01

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (Rollout phase 2; Formatting). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- Translate (en + pl) `features/shell`, `features/auth`, `components/`, `shared/ui`, toasts and confirm dialogs, empty/loading/error states, document titles and metadata.
- Move the src/lib formatting helpers (relative time, bytes, duration, format, plural/countLabel) to the active formatter/locale and ICU plurals; update their specs for en and pl (incl. Polish few/many).
- Add the translated folders to the jsx-no-literals folder list.
- Do not convert feature folders owned by tickets 07–15; leave helper call sites there compiling (keep a compatible API or update call sites mechanically without translating their copy).

## Comments

Merged into feat/web-i18n at c983dfbe.
API for 07–15:
- Formatters: `useFormatters()` (@/lib/use-formatters) or `await getFormatters()` (@/lib/formatters.server): bytes, byteRate, gigabytes, memorySize, duration, uptime, relativeTime, number, dateTime (exact), clockTime. Pure helpers take optional locale. Deprecated: formatDateLocale, formatClockTime, countLabel (use ICU plurals; pluralCategory only when needed).
- Namespaces exist: shell, auth, ui, sharedUi (+ common, errors, localeSuggestion, settingsGeneral, settingsUsers). Add to translatedFolders in lint config.
- StateView: pass `retry: true`. Shared components default to translated labels. DataGridLoadMore.itemLabel must be translated. Theme labels: ui.theme.<value>.
- Navigation labels via useNavigationLabels().
Leftovers owned by feature tickets: search-result artwork matches English scope names; DataGridWorkspace derives scope by stripping "Search " from the placeholder; untranslated shared/model labels (aiModelDisplayName, serviceHealthState, weekdays, ipv4RangeSizeLabel, egressGatewayOptionLabel); backend app.statusLabel (translate via catalog lookup with fallback); appThemeOptions label still used in settings/general.
