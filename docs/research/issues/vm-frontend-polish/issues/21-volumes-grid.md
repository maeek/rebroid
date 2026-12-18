# 21: Volumes grid: filter, selection and delete

**What to build:** The volumes grid on the pool page gets a format filter, checkboxes with bulk delete, a context menu and row actions such as delete (backend delete included), in the shared grid style.

**Blocked by:** 10

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Format filter works
- [x] Delete and bulk delete with confirmation
- [x] Context menu and row actions present
- [x] Volumes in use by a machine warn before deleting

## Answer

The volumes grid on the pool page can now be filtered, selected and deleted.

- Grid: a Format filter (header Filters plus a chip, kept in the address as `?format=`), checkboxes with a selection bar Delete, a context menu (Copy path, Delete; Delete covers the whole selection when several rows are selected) and row actions at the row end (Copy path, Delete). Copy path needs a pool with a directory path.
- Confirmation: lists the volumes and the data they hold, and a warning names the machines using a volume (`volume-actions.tsx`). Use is read when the page loads, from the disks of the host's machines (pool volume or a file under the pool's directory), so it is best effort.
- Orchestrator: `DELETE .../storage-pools/:poolUuid/volumes/:volumeName` (scope `all`; 404 unknown volume, 409 inactive pool) through `deleteVolume` on `LibvirtStoragePoolLifecyclePort`, a real adapter over the newly generated `storageVolLookupByName` and `storageVolDelete` procedures, and the in-memory fake. The pool's volumes are read again afterwards.
- Web: `removeVolumeAction` Server Action; bulk delete runs one call per volume and reports partial failures. `openapi.json` gained the new route.
