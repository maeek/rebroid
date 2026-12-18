# 01: VM grid conventions

**What to build:** Every VM grid (Hosts, admin Machines, Networks, Storage pools, Volumes) looks and behaves like the Docker grids. State chips use the shared colours (Connected is as green as Running, not grey), cell values use the Docker cell styles, empty values show `--`, Refresh and Filters sit in the page header, the columns button no longer overlaps the header border (fix it for every grid that has it), and the Networks grid is no longer always in compact mode. The shared selection bar, context menu and row-action scaffolding is reusable by the grids that follow.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Hosts, Machines, Networks, Pools and Volumes grids share one cell style matching the Docker pages
- [ ] Refresh and Filters are in the header of each VM page, as on Containers
- [ ] The columns button sits inside the grid chrome in every grid
- [ ] Networks grid follows the user's density setting
- [ ] Light, dark, OLED and phone width checked
