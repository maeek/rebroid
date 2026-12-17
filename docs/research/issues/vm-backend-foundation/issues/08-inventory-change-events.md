# Inventory change events

Status: resolved
Type: task
Blocked by: 05

Spec: ../spec.md (libvirt adapter: Events; contracts `LibvirtInventoryEventsPort`).

Implement `LibvirtInventoryEventsPort` for each host. It maps to `InventoryChange`:
- domain lifecycle, reboot, device added and removed, metadata change and agent lifecycle;
- network lifecycle;
- storage pool lifecycle and refresh.

Behaviour:
- **Resubscribing.** Subscribe again on every connect of the event connection, then emit `resynced`. Emit `disconnected` on drop.
- **Buffer overflow** is handled like a reconnect.
- **Unknown events** are skipped.
- **Contract suite.** Extend it with the event kinds each lifecycle action produces on `test:///default`, and with per-host separation.

Done when: The event cases in the contract suite pass against the real daemons, including after restarting a daemon container. `pnpm check` passes.

## Answer

`LibvirtInventoryEventsPort` (token `LIBVIRT_INVENTORY_EVENTS`) and `InventoryChange` are in `libvirt/contracts`; `LibvirtInventoryEvents` hooks into `HostConnectionHooks`: it subscribes to domain lifecycle, reboot, device added/removed, metadata change, agent lifecycle, network lifecycle and storage pool lifecycle/refresh on every connect, emits `resynced` after the host is connected and `disconnected` when its event connection ends, skips unknown events, and treats a buffer overflow as a reconnect by closing the event connection. The event mapping is a documented table (see 08-notes). The event half of the contract suite is `describeInventoryEventsContract` (`libvirt/testing/inventory-events.contract.ts`) and runs against two libvirtd containers, including a daemon restart. Deviation: lifecycle actions are triggered with `virsh` in the container, because the RPC package has no lifecycle procedures before ticket 11.
