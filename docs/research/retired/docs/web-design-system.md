# Web design system

Features compose the shared page, form and grid components. Use this guide to choose a composition.
The components own their dimensions, variants, breakpoints and transitions. Update the shared
primitive when a design change applies across features. [Primitives](../apps/web/src/components/ui) · [Shared layouts](../apps/web/src/shared/ui)

## Console navigation

Give each account the same ordered destinations on desktop and phone. Group device links and APK library under Devices. Group workflows, triggers and run history under Automations. Group service health, access and platform settings under Administration. Use the same group order and permission checks in the mobile drawer. Put creation actions on the relevant collection and keep personal launch shortcuts separate. Use the shared resource navigation for switching between sibling views such as Schedules and Incoming webhooks. Keep global links in the shell. A detail page should identify its parent and provide a link back to its collection. [Navigation definitions](../apps/web/src/features/shell/components/protected-navigation-config.ts)


## Page families

| Surface | Composition |
| --- | --- |
| Protected list or workspace | `StandardPage`, `PageHeader` and `PageContent`. The shell supplies the sidebar offset, outer gutters and skip link. |
| Create, edit or settings page | `EditorPage` with a page header and sections. Group related fields in responsive columns. |
| Resource with multiple views | `ResourceNavigation` for routed links with `aria-current`. The feature owns destinations, permissions and query state. |
| Authentication | `AuthPage` and `AuthPanel` share the console identity and theme controls. |
| Standalone viewer | `ImmersiveViewerPage` gives media the full viewport. Scope keyboard capture to the active surface. |

Use one accessible page heading. Breadcrumbs follow the resource’s place in navigation and link back
to its list. Keep page actions reachable when a long resource name wraps. For resource metadata,
use `DetailFields` in both ready and loading views. Use `ResourceLink` for navigable values and
`ApplicationReference` when showing an app name and ID.

## Tokens and visual hierarchy

Use semantic colors, radii and spacing from the [theme stylesheet](../apps/web/src/app/globals.css).
Keep canvas, panels, controls and floating surfaces neutral across accents. Accent identifies actions,
links, focus and selection. Literal colors belong to artwork, media, charts and user-supplied tags.

Use `Surface` for panels, floating layers and controls. Editor sections and summary panels share the
opaque `surface-editor` treatment. Nested groups sit flat within their containing panel. Use
`Section.description` for helper text and `Section.headingSpacing` for its spacing. Status tones come
from the surface and must remain distinguishable in light, dark and OLED themes.

## Controls and forms

Use `FormField` for label, description and error association. Use `Select` for a short fixed choice,
`SingleSelectCombobox` for a searchable catalog and `MultiSelectCombobox` for multiple relationships.
Retain removable selections, option descriptions, empty states and keyboard access. Give file drops a
keyboard-accessible picker. Page actions belong in the header and dialog actions in the footer.
Personal workflow shortcuts belong to the console shell. Align the right panel with the left navigation’s
top and bottom insets, give the page the space between them, and keep the shortcuts independently scrollable.
On phones, open shortcuts in a drawer from the bottom navigation. Put the add control in the panel
header. During selection, use that space for the count and actions so the row under the finger stays in place.
Use the shared page-header control height for page and section actions, with a primary fill for the main task and an outline for secondary actions.

Keep drafts through failed saves and refreshes. Show field corrections beside the input, reveal errors
inside collapsed groups and show the request reference for a server failure. Save only the fields the
editor owns. Reflect the returned saved value before showing success. Use the shared unsaved-changes
dialog when navigation would discard a draft.

Use `MutationButton` for asynchronous actions and `MutationSwitch` for immediately saved toggles.
Keep pending controls disabled and their status accessible. A lifecycle command can be accepted while
the resource is still starting. Show progress until the operation itself reports completion.
Confirmation dialogs identify the target and consequence. Reserve typed confirmation for broad
irreversible actions. Keep the dialog content mounted through dismissal and restore trigger focus.

## Grids and loading

Compose interactive tables with `DataGridWorkspace`. Use search for small or embedded datasets.
Page inventories with meaningful facets can add the shared filter sheet. Keep structured filters
in validated URL state. Keep active filters visible and restore focus to Filters when the sheet
closes. Clearing filters preserves fixed owner and resource scope.

For collections read as complete snapshots, use the [virtualized grid](../apps/web/src/shared/ui/data-grid/data-grid.tsx)
or [virtualized cards](../apps/web/src/shared/ui/virtual-card-grid.tsx). Search and sort the snapshot
before rendering the visible window. Set `fillPage` on a primary inventory in a grid-toolbar page
so its scroll area uses the space below the header and filters. Embedded lists keep a bounded
scroll area. Use page controls when the data source can return only the
requested page. Apply search, filters and stable ordering before requesting that page.

The shared grid owns the unboxed toolbar, quiet header, transparent body and row separators.
Selection swaps the toolbar in place. Keep inactive controls inert. Bulk actions apply to selected
visible rows. Reveal the incoming controls once when entering or leaving selection mode. Further
selections update the count in place. Keep failed rows selected after a partial success. Use container width to stack
records on narrow screens or retain horizontal scrolling when comparing columns is the task.
[Grid workspace](../apps/web/src/shared/ui/data-grid/data-grid-workspace.tsx)

The component that renders the ready view owns its loading geometry. Route loaders and explicit
Suspense fallbacks reuse its shell, sections, columns and scroll container. Use column metadata
for cell placeholders and `FormLoadingBoundary` for real field groups. Disable data fetching and
mutations while the form is inert. Scope route loaders to the destination they represent.
Preserve the selected resource view and render known headings and controls immediately.
Mask unknown values, health and availability with neutral placeholders.
[Protected route checks](../apps/web/src/features/loading/protected-route-loading-contract.spec.ts) · [Loading layout tests](../apps/web/e2e/page-loading-layout.spec.ts)

Use the [shared code editor surface](../apps/web/src/shared/ui/code-editor-surface.tsx) when the
document is ready and Monaco is still loading. Show the real text immediately, keep focused
plain-text input mounted, and offer the advanced editor once it is ready. Carry the draft and
selection into Monaco on an explicit switch. Keep the document editable in plain text if loading fails.

## Surfaces and feedback

When an action label changes from **Saving…** to **Saved**, keep the control in place and let the
label sharpen as the previous state fades. The same small blur marks a search or switch icon swap,
an observed status change, and an anchored popup opening or closing. Keep input text and surrounding
content sharp. Apply the semantic state immediately, including focus, accessible names and disabled
controls. Reduced motion shows the settled state immediately.
[Action feedback](../apps/web/src/components/ui/action-motion.module.css) · [Popup and icon transitions](../apps/web/src/components/ui/feedback-motion.ts)

Pending-only buttons size themselves for both labels so a longer pending label has room beside other
actions. In the user and group settings editors, fade in the selected tab panel and keep its fields
mounted to retain drafts. Keyboard focus moves to the selected tab immediately.
[Mutation button](../apps/web/src/components/ui/mutation-button.tsx) · [Settings tabs](../apps/web/src/features/settings/users/components/access-editor-layout.tsx)

Use `StatusBadge` for a compact status, `Notice` for contextual feedback, `StateView` for a missing
or unavailable section or page, and `DataGridEmptyState` for empty results. Distinguish an empty
dataset, a filtered result, denied access and a failed read. Offer the action that addresses that
state. Keep grid recovery controls accessible outside the scrolling table.

Export state artwork for its rendered size and compare the graphite gradients and transparent
edges on light and dark backgrounds. The [shared illustration](../apps/web/src/shared/ui/state-illustration.tsx)
reserves space while loading and reveals the image and its accent together after decoding.

On initial dependency failure, show the shared page failure. On refresh failure, keep the last
successful data and drafts, mark them stale and disable actions that need the service. Independent
diagnostics can remain available. Report successful mutations with the success tone.

## Responsive behavior and accessibility

Keep visible keyboard focus, accessible names for icon controls, associated field errors and touch
targets of at least 44 px. Restore focus after menus, sheets and dialogs. On mobile, Back dismisses
the active overlay before navigating. Keep content readable at narrow widths and under zoom. Honor
reduced motion while keeping status changes visible. Shortcuts supplement visible controls and yield
to text editing, modal dialogs and active device keyboard capture.

For user-facing actions and destinations, see the [operator console](operator-console.md). For
desktop, touch and keyboard examples, see the [browser journeys](../apps/web/e2e).
