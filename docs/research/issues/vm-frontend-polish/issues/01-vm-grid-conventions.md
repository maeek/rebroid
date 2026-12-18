# 01: VM grid conventions

**What to build:** Every VM grid (Hosts, admin Machines, Networks, Storage pools, Volumes) looks and behaves like the Docker grids. State chips use the shared colours (Connected is as green as Running, not grey), cell values use the Docker cell styles, empty values show `--`, Refresh and Filters sit in the page header, the columns button no longer overlaps the header border (fix it for every grid that has it), and the Networks grid is no longer always in compact mode. The shared selection bar, context menu and row-action scaffolding is reusable by the grids that follow.

**Blocked by:** None (can start immediately)

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Hosts, Machines, Networks, Pools and Volumes grids share one cell style matching the Docker pages
- [x] Refresh and Filters are in the header of each VM page, as on Containers
- [x] The columns button sits inside the grid chrome in every grid
- [x] Networks grid follows the user's density setting
- [x] Light, dark, OLED and phone width checked

## Answer

The five VM grids now use Docker's cell look, and the columns button is fixed for every grid.

- The columns button was as tall as the 36px header and touched its border. It is now 28px (36px on touch), fixed in `data-grid-column-visibility.tsx`, so all grids get it.
- `DataGridEmpty` (shared `data-grid-cells.tsx`) renders the muted `--` for empty values, with a "No value" label for screen readers.
- `features/virtual-machines/grid/vm-grid-cells.tsx`:
  - `VmStateStatus`: the Docker dot-and-word state cell, so Connected, Active and Running share the green success tone. States still changing pulse.
  - `vmGridPrimaryCell`: a minimum height for the first cell of a row, so single-line grids (Networks) follow the density setting instead of always looking compact. Compact density still wins.
  - `VmRowOpenAction` and `VmOpenMenuItem`: the end-of-row chevron and the row-menu entry that open a row's page. Hosts and Pools use both.
- `features/virtual-machines/grid/vm-inventory-page.tsx`:
  - `VmInventoryPage`: page shell with Refresh at the end of the breadcrumb row and Filters beside it, as on the Docker pages.
  - `useQueriesRefresh`: Refresh for pages backed by cached queries (Hosts, Machines). Server-rendered pages use `useInventoryRefresh`.
- Selection needs no new piece. Pass `selection` to `DataGridWorkspace` and `DataGrid`, with `useRowSelection` from `shared/ui/data-grid`, as the Docker sections do. Tickets 02, 07 and 19 add `rowContextMenu` and bulk actions on top of the pieces above.
- Hosts no longer uses the in-section title layout, so its Filters move to the header like every other grid.
