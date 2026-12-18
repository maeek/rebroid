# 09: Network inspect page

**What to build:** Networks gain an inspect page per network (reached from the grid and from VM links) showing its settings and state, with start, stop and autostart actions.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Network row opens an inspect page
- [x] Page shows forward mode, bridge, IP and DHCP ranges, state and attached machines
- [x] Start, stop and autostart actions work with confirmation where destructive
- [x] Admin only, feature gated, all themes and phone width checked

## Answer

Networks now have an inspect page and the grid has Docker-style actions.

- Page at `/virtual-machines/networks/[hostId]/[networkUuid]` (`admin/network-page-*`). Chips under the title show state, forward mode and autostart. Sections: overview (name, host, UUID, state, autostart, forward mode, bridge), addressing (addresses and DHCP ranges), attached machines (derived from each machine's interfaces on the host, with a notice when unreadable) and the network XML in the code viewer. Header has Start or Stop and the section has an autostart toggle; Stop asks first.
- Orchestrator: `GET/POST/PUT .../networks/:uuid/{xml, actions/:start|stop, autostart}` (administrators only, feature gated), a `LibvirtNetworkLifecyclePort` with the adapter and in-memory fake, and `getNetworkXml` on the inventory port. `networkCreate`, `networkDestroy` and `networkSetAutostart` were added to the libvirt-rpc allowlist and regenerated; OpenAPI contract regenerated.
- Web: Server Actions in `actions/network-actions.ts`, shared `useNetworkActions` hook and `StopNetworksDialog`.
- Grid: checkboxes with Start/Stop selected, row click opens the page, row quick action starts or stops, context menu (bulk entries, open, start/stop, autostart).
- Checked in dark, light, OLED-style dark and phone width; targeted tests, typecheck and lint pass. No full suite run, as requested.
