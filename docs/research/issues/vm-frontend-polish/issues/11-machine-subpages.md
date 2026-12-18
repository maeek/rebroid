# 11: Machine subpages

**What to build:** The machine page splits into routed subpages like the container page: Overview, Console, XML, Hardware and Edit. Navigation between them follows the container page's subpage convention.

**Blocked by:** 08

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Each subpage has its own route and loads independently
- [ ] Current subpage is marked in the navigation
- [ ] Permissions hide subpages the user cannot use
- [ ] Mobile navigation checked

## Answer

The user machine page `/machines/vm/[hostId]/[uuid]` now has routed subpages, each with its own `page.tsx` and `loading.tsx` (the shared machine skeleton): Overview (the page itself), `/console`, `/xml`, `/hardware` and `/edit`. Activity (administrators) stays a query on the overview, `?view=activity`, because the activity table builds its own links from that query. Old `?view=console|hardware|settings` links redirect to the matching route.

- Routes and links: `virtualMachineViewHref(hostId, uuid, view)` in `shared/model/machines/virtual-machine-links.ts` returns the route for each view; `virtualMachineSubpages` lists the routed ones. Pages pass `routeView` to `VirtualMachinePageEntry`.
- Permissions: `machineViewsFor` hides the tab and the route 404s. XML and Hardware need `viewBackendDetails`; Console needs open or configure console; Edit needs `editDetails` or `changeAutostart`; Activity is for administrators.
- Hardware shows only disks, interfaces and graphics now; the domain XML moved to `/xml`. Settings was folded into `/edit`, which holds a "Machine details" panel (opens the existing details dialog) and the autostart switch. Tickets 12-18 fill `/edit` (`MachineEditSections` in `machine-sections.tsx`) and `/hardware` (`MachineHardwareSection`); `/xml` is `MachineXmlSection`.
- The four new routes are in the protected-route-loading-contract spec list.
- The admin raw machine page (`/virtual-machines/machines/[hostId]/[uuid]`) is a single page with no sections to split, so it is unchanged.
