# 25: Machine subpages everywhere, a Devices subpage and a readiness strip

**What to build:** Both machine pages (the user's machine page and the admin raw machine page) use the same routed subpages with the container-style tab switch, so nothing important sits as a section under another section. The XML is its own subpage on both, never a block beneath Hardware. Hardware and the device editor become one Devices subpage: everyone who can view backend details sees the device list, and administrators edit from the same list. Console readiness becomes a compact capability strip instead of a large labelled panel.

- Subpages on both pages: Overview, Console, XML, Devices, Activity (administrators). The admin raw page gets the same routes under the Administration path, with the same tab component and loading states as the user page.
- Devices subpage: one flat list inside a single container, grouped by kind (Disks, Network interfaces, Graphics) with a thin group label and no cards inside boxes. Columns: icon, name, kind as muted text, detail (source, network, socket) with links to the pool volume or network page, and row actions (Copy, Open). State-like values use the dot-and-word status of the grids. On a phone each row is two lines. For administrators the same rows are the left-hand list of the device editor from ticket 18 (detail pane to the right, Settings and XML tabs), so the editor is the Devices subpage, not a separate section.
- Readiness strip on the Overview, replacing the Console readiness panel: Open console first, then compact items with a dot and a short label (VNC ready, Keyboard US, Pointer tablet, Clipboard off, Automation idle, Viewer input on). Green is working, amber a limitation, grey off or idle. The reason for a limitation shows in a popover on hover or tap, not as small text under a field. On a phone the strip wraps and Open console is full width. The Console subpage keeps the full labelled list with reasons and the Set up and Restart actions.
- No state or label is shown twice on a page.

**Blocked by:** 18

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] The admin raw machine page has the same routed subpages and tab switch as the user page
- [x] The XML is its own subpage on both pages and no longer sits below another section
- [x] The Hardware subpage is replaced by a Devices subpage with a flat grouped list, and administrators edit from it
- [x] Disks and networks in the list link to their pool volume and network page
- [x] Console readiness is a capability strip with reasons in a popover; the full list stays on the Console subpage
- [x] The new routes are in the route-loading contract list; English and Polish copy; tests updated
- [ ] Light, dark, OLED and phone width reviewed on the merged result

## Answer

Both machine pages now share the tab switch (`MachineViewNavigation`, the container-style `ResourceNavigation`) and the same subpages: Overview, Console, XML, Devices and Activity (administrators).

- Routes: the user page keeps `/machines/vm/[hostId]/[uuid]` plus `/console`, `/xml` and `/devices`; the admin raw page gained `/virtual-machines/machines/[hostId]/[uuid]/console`, `/xml` and `/devices`, each with a loading state. Activity is `?view=activity` on both overviews. `virtualMachineViewHref` and `rawVirtualMachineViewHref` build the links. `/hardware` and `/edit` redirect to `/devices` in `next.config.js`; `?view=hardware|edit|settings` redirect there too (`legacyVirtualMachineView`). Both route lists in the protected-route-loading contract are updated.
- Devices: Hardware and the ticket 18 editor are one subpage. `DeviceList` (`machine/devices/device-list.tsx`) is a single bordered container with thin group labels (Resources in the editor, Disks, Network interfaces, Graphics) and flat rows: icon, name, kind as muted text, detail, with a Copy and an Open action; the detail is a link to the pool volume or network page when one matches. Rows are two lines on phones. Without edit rights it is read-only (`machineDeviceItems`). For administrators who may edit it is the left-hand list of the editor, in `compact` two-line form, with the dot-and-word status (Modified, New, Removed, Needs attention) and Undo; the detail pane and unsaved changes bar are unchanged. The editor lost its outer panel. Cards and `HardwareSection` (`raw-machine-sections.tsx`) are gone.
- Overview: the Console readiness panel became a capability strip (`ConsoleCapabilityStrip`): Open console first (full width on phones), then dot and short label items (VNC ready, Keyboard US, Pointer tablet, Clipboard off, Automation idle, Viewer input on). Green is working, amber a limitation or a reason, grey off or idle. Each item opens a popover (hover or tap) with the name, state and reason. The Console subpage keeps the full labelled list with Set up and Restart (the admin Console subpage reuses it with an Open console button).
- No duplicates: the overview details no longer repeat the state (the header shows it). Autostart moved from the Edit subpage into the overview details as a switch; Machine details stays the Edit button there.
- Layout contract: the real cause of the `add-pool-dialog.tsx` failure was two switch `FormField`s without an explicit `layout`; they are now `layout='horizontal'`. The loading contract also lists the network page route that dev was missing.
- Checked with typecheck, eslint and targeted tests (virtual-machines, machine links, route loading and layout contracts, i18n); no browser review (user rule), so light, dark, OLED and phone width are still to check on the merged result.
