# 10: Storage pools grid and pool page

**What to build:** The pools grid shows capacity as a percentage plus used and free (`% · 351 GB of 410 GB · 60 GB free`) and gets checkboxes and a context menu. The pool page uses a status chip instead of the filler description, shows Capacity as its own section with a progress bar, and offers autostart, activate or deactivate and a Danger zone Remove.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Capacity cell shows percent, used of total and free
- [x] Pool page has a status chip and a separate Capacity section with a progress bar
- [x] Autostart, activate, deactivate and remove actions work with confirmation
- [x] Grid has selection and a context menu

## Answer

The pools grid and the pool page are now manageable.

- Grid: the capacity cell reads `36% · 180 GB of 500 GB · 320 GB free`. Rows have checkboxes, a selection bar (Activate, Deactivate, and icon buttons for autostart on and off) and a context menu with the same actions plus Remove. Deactivate asks for confirmation. Remove needs an inactive pool and the typed pool name.
- Pool page: the header shows the state chip instead of the description, with Activate or Deactivate beside it. Overview holds host, type, path, UUID and the autostart switch. Capacity is its own section with a progress bar (warning tone from 90%) and allocated, free and total figures. A Danger zone at the bottom removes the pool.
- Orchestrator: `POST .../storage-pools/:poolUuid/actions/(activate|deactivate)`, `PUT .../autostart` and `DELETE .../storage-pools/:poolUuid`, for scope `all` only. They run through a new `LibvirtStoragePoolLifecyclePort`, a real adapter over four newly generated `libvirt-rpc` procedures, and an in-memory fake. Removal needs an inactive pool, otherwise 409.
- Web: Server Actions in `server/orchestrator/virtual-machines/actions/storage-pool-actions.ts`. `openapi.json` gained the new routes (and the existing host `reconnect` route that was missing from it).
