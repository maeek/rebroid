# Networks and storage pools admin

Status: resolved
Type: task
Blocked by: 13

Spec: ../spec.md (Administration → Virtual machines: Networks, Storage pools).

These pages are read-only until phase 6.

- **Networks.** `/virtual-machines/networks`, a DataGrid across hosts with a host filter.
- **Storage pools.** `/virtual-machines/storage-pools` with a capacity resource bar.
- **Volumes.** `/virtual-machines/storage-pools/[hostId]/[poolUuid]` lists the pool's volumes.
- **Unavailable hosts.** A host that isn't available shows a `Notice` in place of its rows.

Done when: component tests cover several hosts, a stale host and an empty pool, and the routes are feature-gated.

## Answer

- **Routes.** `/virtual-machines/networks`, `/virtual-machines/storage-pools` and `/virtual-machines/storage-pools/[hostId]/[poolUuid]`, each behind `requireFeature('feature.virtual-machines')` plus the admin layout. Both lists take `?host=` (the links from the host page) and open pre-filtered; an unknown host id is ignored. `unbuiltPages` is gone, because every VM nav page now exists (its spec test went with it).
- **Reads.** The orchestrator only has per-host reads, so the server page reads each enabled host in parallel (`inventory-page-data.server.ts`). A host whose read fails keeps its place with no rows and a warning Notice ("could not be read"); unavailable or stale hosts get the shared `HostReadStatusNotices`. Disabled hosts are skipped. The data is the server render; there is no live stream or polling, since these pages are read-only inventory until phase 6 (reload to refresh).
- **Grids.** DataGrid `fillPage`, host filter, search in the `resources` scope, own sorting. Pools show capacity as a `role='meter'` resource bar (allocation over capacity, warning tone from 90%, a dash when capacity is 0) with "allocated of capacity, free" under it. A pool row opens its volumes; the volumes page shows a pool details panel (host, type, path, state, autostart, capacity) over the volumes grid (name, format, capacity, allocation; unknown sizes show a dash).
- **Preview.** `skeleton-contract-test?editor=vm-inventory-{networks,networks-lab-1,pools,volumes,volumes-empty}` on fixtures (several hosts, a stale host, a never-read host, a failed read, an empty pool). Checked in light, dark, OLED and phone width; shots `t16-*`.
- **Tests.** `inventory-pages.spec.tsx` (several hosts, stale, unknown and failed host, `?host=` filter, resource bar, empty pool, volumes), `inventory-model.spec.ts`, and the three routes in `feature-gated-routes.spec.ts`.
