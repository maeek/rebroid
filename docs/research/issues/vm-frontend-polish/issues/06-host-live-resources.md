# 06: Host live resources

**What to build:** Find out what libvirt exposes for the host node (CPU, memory and similar) and show it as a live Resources section on the host page, like the container preview. If nothing useful is exposed, record that in the Answer and show only what exists.

**Blocked by:** 03

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] The Answer records which node statistics libvirt gives and which are used
- [x] An orchestrator route returns them for a connected host
- [x] The host page shows live charts or meters following the container preview style
- [x] The section handles disconnected and local hosts

## Answer

Yes: libvirt exposes live node statistics, and the host page now shows them in a Live resources section.

- **What libvirt gives:** `virNodeGetCPUStats` (remote procedure 227, `NODE_GET_CPU_STATS`) returns cumulative CPU times in nanoseconds: `kernel`, `user`, `idle`, `iowait`, summed over all CPUs (cpuNum -1). A rate needs two samples. `virNodeGetMemoryStats` returns `total`, `free`, `buffers` and `cached` in KiB (cell -1 = whole node). `virNodeGetInfo` gives the logical CPU count. Each statistics call is made twice: nparams 0 asks for the field count, then the real read. Drivers without node statistics (for example `test:///`) answer Unsupported, which the route returns as 422.
- **Used:** CPU busy share per sample interval ((total delta - idle delta) / total delta), used memory (`total - free - buffers - cached`) with total as the chart ceiling, and the CPU count. libvirt's own `utilization` field is not used. Not used: per-CPU stats, NUMA cells, free-memory-only calls.
- **rpc package:** added `REMOTE_PROC_NODE_GET_CPU_STATS` and `REMOTE_PROC_NODE_GET_MEMORY_STATS` to `scripts/allowlist.txt` and regenerated `src/generated/protocol.ts`.
- **Orchestrator:** `LibvirtInventoryPort.readHostResources` (service, plus in-memory support with growing counters), `GET /virtual-machines/hosts/:hostId/resources` on the admin hosts controller. A host that is not connected answers 503. The OpenAPI document and generated schema were updated (`openapi.json` patched by hand because no orchestrator could run against it; `openapi:check` passes).
- **Web:** BFF route `/api/bff/virtual-machines/hosts/[hostId]/resources`, `HostResourcesSection` placed after Overview. It reuses `LiveResourceChart` and `LiveResourceCard` (now exported) with the container preview's 5 s sampling, pause and clear. Not-connected hosts (including disabled and unreachable) get an info Notice and no polling; the local host works like any other. The `vm-hosts-*` preview stubs the resources route.
- **Not verified in a browser:** per the no-dev-server rule, only typecheck, lint and targeted tests were run.
