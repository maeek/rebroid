# 03: Host page layout: overview first-class, Connection first

**What to build:** The host page leads with the editable Connection section, then informational sections. The old Status section becomes Overview, built like the container overview with reused components: chips under the name (for example Connected, Local or SSH) following the container status and service health chips, and no duplicated state. The former Console section is reframed as socket information shown like container details, only where the socket provides something useful. Networks and Storage pools stay as links that open those pages filtered by this host. The save and revert bar is glued to the bottom of the screen, not to the Connection section.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Connection section is first, followed by Overview and other info
- [x] Overview reuses container overview components and chips; state is not repeated
- [x] Console info is shown as host details or removed if it carries nothing useful
- [x] Links to Networks and Storage pools carry the host filter and the pages honour it
- [x] Unsaved-changes bar is fixed to the bottom of the viewport
- [x] All themes and phone width checked

## Answer

The host page now leads with the editable Connection section (remote hosts), followed by Overview, Networks and storage pools, Access key and Remove host. A state notice (changed or unavailable key) sits above the page content.

- The state badge and a Local or SSH chip sit under the name. Overview (formerly Status) no longer repeats the state; it lists since, hostname, libvirt, QEMU, KVM, machine count, the console channel and its last failure, and the reason, using `DetailFields` like the container overview. The connection checklist stays in Overview while connecting.
- The Console section is gone. The console channel is a field in Overview for SSH hosts, with the last failure shown only when there is one.
- The Networks and Storage pools links carry `?host=`; both pages already honour it through `initialHostFilter`.
- The unsaved-changes bar was a grid item inside the sections grid, so its sticky dock was bound to its own grid row. `HostConnectionSection` now renders the following sections as children and the bar outside the grid, so it stays at the bottom of the viewport.
- Screenshots: `p03-*` in the shots folder (desktop light, dark and OLED; phone light and OLED; connecting and local variants).
