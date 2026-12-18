# 13: VM live performance

**What to build:** The VM overview shows live CPU, memory, disk and network readings like the container inspect page, from libvirt domain statistics (what virt-manager shows). Add the orchestrator route and the live charts.

**Blocked by:** 11

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Orchestrator exposes domain statistics for running machines
- [x] Overview shows live charts in the container-inspect style
- [x] Stopped or unreachable machines show an explanatory empty state
- [x] Answer records which statistics libvirt provides

## Answer

The machine Overview shows a Performance section (`machine-performance-section.tsx`) with CPU, memory, disk I/O and network I/O cards, polled every 5 s through `GET /api/bff/virtual-machines/machines/:hostId/:uuid/stats`, which reads the orchestrator's `GET /hosts/:id/machines/:uuid/stats`. History is page state only (120 points); rates are computed in `machine-performance-history.ts`. A stopped machine, an unreachable host and a machine without statistics each show an explanatory notice.

Libvirt domain statistics provided (a snapshot per request; counters are cumulative since the domain started, so the UI derives rates from consecutive samples):

- CPU: total CPU time of all virtual CPUs in ns (counter; shown as a share of the vCPUs over wall time) and the vCPU count (gauge). User and system time are available from libvirt but only the total is used.
- Memory (gauges): balloon current, maximum, available (what the guest sees), unused/usable and the hypervisor's resident set size. Used memory needs the guest's balloon driver; without it the resident size is shown.
- Disks, per block device (counters): bytes read and written, read and write requests. The UI sums bytes over disks into read and write bytes/s.
- Network, per interface (counters): bytes and packets received and sent. The UI sums bytes over interfaces into rx and tx bytes/s.
