# 25: Machine subpages everywhere, a Devices subpage and a readiness strip

**What to build:** Both machine pages (the user's machine page and the admin raw machine page) use the same routed subpages with the container-style tab switch, so nothing important sits as a section under another section. The XML is its own subpage on both, never a block beneath Hardware. Hardware and the device editor become one Devices subpage: everyone who can view backend details sees the device list, and administrators edit from the same list. Console readiness becomes a compact capability strip instead of a large labelled panel.

- Subpages on both pages: Overview, Console, XML, Devices, Activity (administrators). The admin raw page gets the same routes under the Administration path, with the same tab component and loading states as the user page.
- Devices subpage: one flat list inside a single container, grouped by kind (Disks, Network interfaces, Graphics) with a thin group label and no cards inside boxes. Columns: icon, name, kind as muted text, detail (source, network, socket) with links to the pool volume or network page, and row actions (Copy, Open). State-like values use the dot-and-word status of the grids. On a phone each row is two lines. For administrators the same rows are the left-hand list of the device editor from ticket 18 (detail pane to the right, Settings and XML tabs), so the editor is the Devices subpage, not a separate section.
- Readiness strip on the Overview, replacing the Console readiness panel: Open console first, then compact items with a dot and a short label (VNC ready, Keyboard US, Pointer tablet, Clipboard off, Automation idle, Viewer input on). Green is working, amber a limitation, grey off or idle. The reason for a limitation shows in a popover on hover or tap, not as small text under a field. On a phone the strip wraps and Open console is full width. The Console subpage keeps the full labelled list with reasons and the Set up and Restart actions.
- No state or label is shown twice on a page.

**Blocked by:** 18

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] The admin raw machine page has the same routed subpages and tab switch as the user page
- [ ] The XML is its own subpage on both pages and no longer sits below another section
- [ ] The Hardware subpage is replaced by a Devices subpage with a flat grouped list, and administrators edit from it
- [ ] Disks and networks in the list link to their pool volume and network page
- [ ] Console readiness is a capability strip with reasons in a popover; the full list stays on the Console subpage
- [ ] The new routes are in the route-loading contract list; English and Polish copy; tests updated
- [ ] Light, dark, OLED and phone width reviewed on the merged result
