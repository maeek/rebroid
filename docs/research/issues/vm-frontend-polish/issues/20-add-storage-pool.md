# 20: Add storage pool

**What to build:** Admins can create a storage pool on a host from the Storage pools page (backend create included), starting with directory pools.

**Blocked by:** 10

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Add pool flow with validation
- [x] Pool appears in the grid and starts if requested
- [x] Tests against the in-memory libvirt

## Answer

Admins can add a directory storage pool from the Storage pools page.

- Web: an Add storage pool button in the page header opens a ResponsiveDialog (dialog on desktop, drawer on mobile). Fields: host (connected hosts only, defaulting to the `?host=` filter), name, a fixed Directory type, target path, Autostart and Start now (both on by default). Name and path are checked after the field was left once, with en and pl messages. A name the host already uses shows on the name field; other failures show in a Notice. Success toasts, closes and refreshes the grid. Validation policy is shared in `shared/model/virtual-machines/storage-pool-input.ts`.
- Server Action `createStoragePoolAction` (admin only) validates with the same policy and returns safe errors (409 maps to a conflict).
- Orchestrator: `POST /virtual-machines/hosts/:hostId/storage-pools` for scope `all`, through `StoragePoolLifecycleService.create` (admitted as `vm_change`, serialized per host, name checked against a fresh pool read) and the port's new `create`. The adapter defines the pool XML (escaped), builds the directory, then applies autostart and start; if a later step fails the definition is undefined again. The in-memory fake implements the same behaviour.
- libvirt-rpc: allowlist gained `REMOTE_PROC_STORAGE_POOL_DEFINE_XML` and `REMOTE_PROC_STORAGE_POOL_BUILD`, generated.
- `openapi.json` and `schema.ts` gained the route and `CreateStoragePoolDto` (hand-inserted, `openapi:check` passes).
- Checks run: targeted orchestrator jest (controller, adapter), targeted vitest (action, model, dialog, inventory pages, i18n), typecheck of both apps, eslint and prettier on touched files, `openapi:check`, `libvirt-rpc:check`. Screenshots: `p20-add-pool-*`.
