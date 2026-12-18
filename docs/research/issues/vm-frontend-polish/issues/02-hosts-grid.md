# 02: Hosts grid: filters, selection and actions

**What to build:** The Hosts list gets filters (kind, state and others that fit), checkboxes with bulk actions (enable, disable, reconnect), a context menu and a right-hand row action such as Disconnect or Try now.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Filters by kind and state work and persist in the URL
- [x] Checkboxes enable bulk enable, disable and reconnect with confirmation where destructive
- [x] Context menu and row actions offer the same actions
- [x] Row actions never open a dead menu when a host is unreachable: unavailable actions are disabled with a reason

## Answer

The Hosts grid now has filters, checkboxes with bulk actions, a context menu and a row action.

- Filters by type (local or SSH), state and console session sit in the header Filters sheet with chips. They are written to the URL (`kind`, `state`, `console`) with `history.replaceState`, so a reload or shared link keeps them, and unknown values are ignored. Logic is in `host-model.ts` (`hostFiltersFromParams`, `hostFiltersSearch`, `filterHosts`).
- Checkboxes use the shared selection bar with Reconnect, Enable and Disable. `use-host-actions.ts` runs them through the existing `reconnectHostAction` and `updateHostAction({ enabled })`, with one summary toast per action. A host an action does not apply to is left out of that action.
- Disable asks first in a `ConfirmMutationDialog` that lists the hosts and says running machines keep running. Enable and Reconnect do not ask.
- The row action at the end of the row is Enable for a disabled host, "Try now" while a host is connecting or unreachable, otherwise Reconnect. Open moved to the row menu and the name link.
- The context menu offers Open, Reconnect or Try now, Enable and Disable. On a row inside a multi-row selection it acts on the whole selection with counts.
- An unavailable action is disabled with the reason shown in the menu and as the button's title: the local host cannot be enabled or disabled, a host already in that state, and a disabled host cannot reconnect until enabled. Nothing opens a dead menu.
- Checked in dark desktop with preview fixtures (shots `p02-*`); the other themes use shared pieces and were not rechecked.
