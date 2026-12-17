# Networks and storage pools admin

Status: ready-for-agent
Type: task
Blocked by: 13

Spec: ../spec.md (Administration → Virtual machines: Networks, Storage pools).

These pages are read-only until phase 6.

- **Networks.** `/virtual-machines/networks`, a DataGrid across hosts with a host filter.
- **Storage pools.** `/virtual-machines/storage-pools` with a capacity resource bar.
- **Volumes.** `/virtual-machines/storage-pools/[hostId]/[poolUuid]` lists the pool's volumes.
- **Unavailable hosts.** A host that isn't available shows a `Notice` in place of its rows.

Done when: component tests cover several hosts, a stale host and an empty pool, and the routes are feature-gated.
