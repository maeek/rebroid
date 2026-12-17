# Data grid redesign proposal

Status: proposal, 2026-12-09. Covers `apps/web/src/shared/ui/data-grid` and its 28 production usages.

## What makes the current grids feel unfinished

Seen on Firewall, Containers, Images and Networks (desktop 1600px and phone 375px):

1. **No container.** The header is a filled pill band and rows float on the page with hairlines. The grid, its toolbar (in the breadcrumb bar, top right) and its section title (above, left) read as three unrelated things.
2. **Everything is green.** Name, image, network and device are all accent links, so nothing is primary and every cell looks clickable.
3. **Selection is always on.** A checkbox column on every row plus an idle "Select rows for bulk actions" line costs a column and a row before the user has asked to select anything.
4. **Columns spread across the whole width.** Content sits at the left of wide columns, with large dead gaps (Networks: Subnet to Gateway is about 280px of nothing). Numbers are left-aligned.
5. **Inconsistent status.** Outlined pills in four styles (Created, Unverified, managed, Spoofing required), with "Error" as plain text in a Runtime column.
6. **Redundant and raw values.** A `managed` chip on every row while the filter already says "Rebroid managed". Full UUIDs truncated mid-string. Absolute dates where relative ones scan faster.
7. **Rows aren't targets.** Only the name link opens the item. There's no row hover, and actions sit in a `⋮` that is always visible.
8. **Phone.** Grids without `compactSlot` metadata (Containers, Images, Networks, Firewall's own columns, scheduled tasks, casting sessions) fall back to a sideways-scrolling table that shows one column. Grids with it keep a lone sortable header ("User ^") and a checkbox gutter.

## References

- **Linear issue list:** dense rows; the leading icon turns into a checkbox on hover; `x` selects, `Shift`-click selects a range; a floating bulk bar appears at the bottom; group headers with counts; `j`/`k` keyboard navigation.
- **Vercel deployments, Railway services:** the list lives in one bordered panel; status is a coloured dot plus a word; relative time; row actions appear on hover; the whole row opens the detail.
- **Stripe tables:** right-aligned tabular numbers; muted secondary values; filter chips above the list ("+ Add filter"); a count and pagination in a footer.
- **GitHub Primer DataTable:** explicit cell types (text, number, relative time, status), a fixed set of densities, and responsive "list" fallback rules.
- **Docker Desktop:** inline start/stop on the row with the container state as a dot, so the most common action needs no menu.
- **iOS Mail and Files, Linear mobile:** inset grouped list rows (leading icon, title, subtitle, trailing value); tap opens; long-press or Edit enters selection; bulk actions in a bottom toolbar; per-row actions in a bottom sheet.

## Proposed design: desktop

**Panel.** The grid renders inside one `panel` surface with its own header: title, count, search (`/` focuses it), filter chips with "+ Filter", and a single "View" button that merges columns, density and sort. The page header keeps only page-level actions ("Build image", "New user"). This replaces both the breadcrumb-bar Filters button and the separate section heading.

**Header row.** Transparent, muted 12px text, sticky inside the panel. The sort arrow shows on hover and on the active column only.

**Rows.**
- 44px comfortable, 36px compact. Hover fills with `bg-foreground/5`.
- The whole row is the activation target (`rowActivation` everywhere a detail page exists); a `→` appears at the end on hover.
- The title column is foreground and medium weight, with a muted secondary line or inline mono ID. A copy button appears on hover, and long IDs are shortened to 12 characters.
- References to other resources (image, network, device) are muted text that underlines on hover. Accent colour is reserved for focus and selection.

**Cell types.** Columns declare `meta.kind`: `title | text | reference | status | number | bytes | time | id | tags`. The grid owns their rendering:
- `status`: dot plus word, tone from `success | warning | danger | neutral | info`.
- `number`, `bytes`: right-aligned, tabular figures.
- `time`: relative, with the absolute time on hover.
- `tags`: at most two chips, then "+n".

This removes the per-grid ad hoc badges.

**Column sizing.** One flexible column (the title) takes the remaining width; the others size to content with a min/max. No more stretched gaps.

**Selection.**
- Checkboxes are hidden until you hover a row, focus it, or select something. On a touch-and-mouse device they stay visible.
- `x` toggles the focused row; `Shift`-click selects a range; `Esc` clears.
- With one or more rows selected, a floating pill appears at the bottom centre of the panel: "3 selected · actions · ✕". The idle "Select rows for bulk actions" line goes away.

**Row actions.** A grid can mark one or two actions as inline (for example Start/Stop for containers, Revoke for sessions); they appear on hover beside `⋯`. Right-click opens the same menu. On keyboard focus the actions stay visible.

**Grouping.** Sticky group headers with a count and an optional collapse, for example containers by state or permissions by area. This already exists as `getRowGroupLabel` and gets the new header style.

**Keyboard.** `↑`/`↓` or `j`/`k` move the focus, `Enter` opens, `x` selects, `/` searches, `Esc` clears the selection and then the search.

**Footer.** "3 of 12" with "Clear filters" when filtered, plus pagination when it's used.

**Redundancy rule.** A column or chip that equals an active filter value is hidden (for example `managed` under "Rebroid managed").

## Proposed design: phone (below 640px of container width)

Different component, same column definitions. No table, no header row.

**Row template.** Each column declares a phone slot via `meta.mobile`: `leading | title | subtitle | trailing | meta | hidden`.
- `leading`: icon, avatar or status dot.
- `title`: one line.
- `subtitle`: at most two muted values joined with " · ".
- `trailing`: a status or a single value.
- `meta`: extra key and value lines, shown only on the detail.

Every grid must provide a title; the type check enforces it. This replaces the CSS-only `compactSlot` layout and fixes the Docker grids, which currently scroll sideways.

**Interaction.**
- Tap opens the row; long-press, or "Select" in the header, enters selection mode. Round checkboxes slide in, and the header shows "n selected · Select all · Done".
- Bulk actions sit in a toolbar above the tab bar.
- `⋯` opens the row's actions in a bottom sheet (`drawer.tsx`).

**View sheet.** Search sits in the header; Filter, Sort and Columns live in one bottom sheet. Filter chips show under the title.

**Grouping.** Inset section headers with counts, iOS style.

**Swipe actions.** Left out on purpose for now: too easy to trigger destructive actions by accident and hard to discover. They could come back later for non-destructive actions only.

## Loading and performance

Today:
- Rows are virtualised only above 32, and never when grouped or loading.
- 5 grids use offset pages: activity log, workflows, triggers, run history, device run history.
- The other 23 fetch their whole list and filter and sort it in the browser.
- `DataGrid` opts out of the React Compiler (`'use no memo'`), so hover and selection state re-render every row.

### One data-source contract, three modes

```ts
source:
  | { mode: 'client'; rows: T[] }                          // small, bounded lists (services, features)
  | { mode: 'pages'; page: Page<T>; onPageChange; total }   // audit-style lists where position matters
  | { mode: 'infinite'; pages: T[][]; hasMore; loadMore; total? } // long, growing lists
```

- **`infinite`** is built on TanStack Query's `useInfiniteQuery`, which the app already ships. It uses cursor-based requests, so new rows arriving don't shift pages.
  - The virtualiser's visible range triggers `loadMore` when the last 10 rows come into view.
  - A "Load more" button stays as the keyboard and screen-reader fallback, and for when a page fails ("Couldn't load more. Try again.").
  - Placeholder skeleton rows show while the next page loads, and the scroll position is kept.
  - `aria-live` announces "Showing 150 of 1,204".
- **`pages`** keeps the current footer, but the page, sort and filters live in the URL (`use-routed-grid-query`). The next page is prefetched while the user hovers or focuses "Next".
- **Phone** uses `infinite` for any grid that isn't `client`. The pager doesn't fit a thumb-driven list.
- When a grid is `pages` or `infinite`, sorting, filtering and search move to the server. The search box debounces at 250ms and cancels the previous request with `AbortSignal`. Today's `searchRemoteItems` already passes a signal.
- Bulk "Select all" in a remote mode becomes "Select all 1,204 matching". The selection is sent as the filter, not as a list of IDs (`selectAllLimit` stays as the safety cap).

### Rendering budget

Targets: 10,000 rows scroll at 60fps on a mid-range phone, and hover, select and open respond within 100ms.

- **Virtualise everything over 50 rows, grouped grids included.** Group headers become virtual items with `position: sticky`. Measured row heights stay; the estimate is per density.
- **No per-row React state for hover.** Hover, hover-revealed checkboxes and inline actions are pure CSS (`:hover`, `:focus-within`, `[data-selected]`). Selection lives in a `Set` read through a selector, so toggling one row re-renders that row only.
- **Remove `'use no memo'`.** Make column definitions and cell renderers stable so the React Compiler can memoise rows. Cell `kind` renderers are module-level components.
- **Stable row keys** from `getRowId`. No index keys in the virtual window.
- **Cheap cells:**
  - Relative times share one ticking clock per grid, not a timer per cell.
  - Copy buttons and menus mount on hover or focus, not on every row.
  - Avatars and icons are lazy.
- **`content-visibility: auto`** on group sections in non-virtual `client` grids under 50 rows. This is cheap insurance for heavy cells.
- **Polling grids** (containers, active runs) merge updates by ID, so unchanged rows keep their identity and don't re-render.

### Back-end requirement

`infinite` needs cursor pagination with sort and filter on the orchestrator list endpoints. The likely first targets are those that grow without bound: activity log, run history, webhooks deliveries, containers and images on shared hosts, and the APK library. Endpoints that stay small (services, features, providers, groups) remain `client`. Before phase 2, take an inventory of which orchestrator endpoints already accept `limit`, `cursor` or `offset`.

### Verification

- A perf fixture on `/skeleton-contract-test` renders 10,000 generated rows, grouped and ungrouped. An e2e check scrolls it and asserts no long tasks over 50ms (`PerformanceObserver`).
- A unit test asserts that toggling one row's selection renders only that row (React Profiler `onRender` count).
- An e2e test for `infinite`: scroll to the end loads the next page once, a failed page shows retry, and filtering resets to the first page.

## API changes

```ts
meta: {
  kind?: 'title' | 'text' | 'reference' | 'status' | 'number' | 'bytes' | 'time' | 'id' | 'tags'
  mobile?: 'leading' | 'title' | 'subtitle' | 'trailing' | 'meta' | 'hidden'
  inlineAction?: boolean      // on a row action column: show on hover
  hideWhenFiltered?: string   // filter id that makes this column redundant
}
DataGridProps: {
  title?: string               // panel header; DataGridWorkspace passes its sectionTitle
  density?: 'comfortable' | 'compact'
  bulkActions?: ReactNode      // rendered in the floating pill or the phone toolbar
}
```

`compactSlot` maps onto `mobile` during migration (`title→title`, `details→subtitle`, `status→trailing`, `control→trailing`, `sort→hidden`), so the 19 grids that use it keep working before they are touched.

## Usages

28 production grids. Legend: Sel = selection, Act = row activation, Menu = context menu, Grp = groups, Virt = virtualised, Compact = already has `compactSlot`.

| Area | Grid (file) | Sel | Act | Menu | Other | Compact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Docker | Containers (`platform/components/runtime-containers-section.tsx`) | ✓ | | ✓ | Virt | | Inline Start/Stop; state groups; phone fix needed |
| Docker | Images (`runtime-images-section.tsx`) | ✓ | | ✓ | Virt | | `bytes` size, `time` created; tags column |
| Docker | Networks (`runtime-networks-section.tsx`) | ✓ | | ✓ | Virt | | Subnet and gateway as `id` mono |
| Docker | Related containers (`platform/details/related-containers-grid.tsx`) | | | ✓ | Virt | ✓ | Embedded in detail pages; use compact density |
| Security | Firewall policies (`platform/pages/firewall/sections/firewall-settings.tsx`) | ✓ | | | Virt | | Runtime "Error" becomes a status; phone fix needed |
| Security | Users (`settings/users/components/users-grid.tsx`) | ✓ | | ✓ | Virt | ✓ | Avatar as `leading` |
| Security | Groups (`groups-section.tsx`) | ✓ | | ✓ | Virt | ✓ | |
| Security | Group membership (`group-membership-grid.tsx`) | | | | | ✓ | Embedded; compact |
| Security | Permission editor (`permission-editor.tsx`) | | | | Grp | ✓ | Control cells (switches); keep grouping |
| Security | Account sessions (`settings/security/ui/account-sessions-section.tsx`) | ✓ | | ✓ | Virt | ✓ | Inline Revoke |
| Audit | Activity log (`settings/activity/table/activity-events-data-table.tsx`) | | ✓ | ✓ | | ✓ | `time` relative; dense by default |
| System | Services (`platform/services/services-grid.tsx`) | | ✓ | | | ✓ | Short list; status column |
| System | Features (`platform/features/features-grid.tsx`) | | | | | ✓ | Control cells |
| System | Maintenance tasks (`settings/scheduled-tasks/.../scheduled-tasks-table.tsx`) | ✓ | | ✓ | Virt | | Phone fix needed |
| System | Display sessions (`settings/casting/casting-sessions-section.tsx`) | ✓ | | ✓ | Virt | | Phone fix needed |
| AI | Providers (`settings/orchestrator/ai-providers/providers-grid.tsx`) | ✓ | | ✓ | Virt | ✓ | |
| AI | Provider models (`provider-models-grid.tsx`) | ✓ | | ✓ | Virt | ✓ | |
| Automations | Workflows (`automations-page/list/automations-table.tsx`) | ✓ | | ✓ | Quick action, pages | ✓ | Quick action becomes an inline action |
| Automations | Triggers (`automations-page/triggers/automation-triggers-table.tsx`) | ✓ | | ✓ | | ✓ | |
| Automations | Run history (`automations-page/traces/automation-traces-section.tsx`) | | | | Pages | ✓ | `time`, duration as `number` |
| Automations | Run steps (`automations-page/traces/automation-run-steps.tsx`) | | | | Virt | ✓ | Embedded |
| Automations | Active runs (`pages/active-workflow-runs/active-workflow-runs-grid.tsx`) | | | | Virt | ✓ | |
| Automations | Webhooks (`pages/webhooks/page.tsx`) | | ✓ | ✓ | Virt | ✓ | |
| Automations | Webhook editor grids (`pages/webhooks/editor-grids.tsx`) | | | | Virt | ✓ | Embedded |
| Devices | APK library (`applications/apks/pages/library/page-client.tsx`) | ✓ | ✓ | | Virt | | Phone fix needed |
| Devices | APK catalog (`applications/apks/pages/catalog/operator-client.tsx`) | | ✓ | | Virt | | Phone fix needed |
| Viewer | Device files (`viewer/tools/runtime-tools-panel/files/runtime-file-list.tsx`) | | | ✓ | Quick action, Virt | | Narrow side panel; always phone layout |
| Viewer | Device run history (`viewer/tools/.../workflows/app-workflow-run-history.tsx`) | | | | Pages | ✓ | Narrow side panel |

Also: `shared/testing/feedback-preview.tsx`, `platform/components/skeleton-contract-fixture.tsx` and `runtime-inventory-loading-section.tsx` (fixtures and loading states).

Embedded and side-panel grids switch layouts on **container** width, not viewport width, so the viewer panels get the phone list on a desktop too.

## Rollout

1. **Shell and styling, no API change.** Panel container and header, transparent column headers, row hover and whole-row activation, muted references, dot status, right-aligned numbers, hover-revealed checkboxes, floating selection pill, removal of the idle selection line. Every grid benefits at once.
2. **Cell kinds and phone list.** Add `meta.kind` and `meta.mobile`, map `compactSlot` onto them, and build the phone list with long-press selection, bottom toolbar and action sheet. Migrate the 9 grids without `compactSlot` first (the Docker ones, Firewall, tasks, casting, APKs, files).
3. **Data and performance.** The `source` contract, `infinite` mode with cursor endpoints, server-side sort, filter and search for remote modes, virtualised groups, CSS-only hover state, and removal of `'use no memo'`. Ship the 10,000-row perf fixture first so every later change is measured.
4. **Behaviour.** Keyboard navigation, inline row actions, the redundancy rule, the density option, footer counts.
5. **Per-grid polish.** Container state groups, relative times, ID shortening with copy.

Verification per phase: unit specs in `shared/ui/data-grid`, the `data-grid-responsive`, `inventory-shortcuts` and `skeleton-layout` e2e suites, and a check of every grid above at 375, 768 and 1440 widths.
