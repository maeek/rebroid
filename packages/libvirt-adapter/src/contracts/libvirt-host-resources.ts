/**
 * The host's live CPU and memory, from libvirt's node statistics
 * (`virNodeGetCPUStats`, `virNodeGetMemoryStats`). The CPU times are counters
 * that only grow, summed over every CPU, so a reader subtracts two samples to
 * get a load. Fields a host's driver does not report are 0.
 */
export interface HostResources {
  /** Epoch milliseconds. */
  collectedAtMs: number;
  /** Logical CPUs, from `virNodeGetInfo`. */
  cpuCount: number;
  /** Cumulative CPU time in nanoseconds. */
  cpu: {
    userNs: number;
    kernelNs: number;
    idleNs: number;
    iowaitNs: number;
  };
  /** Kibibytes. `total - free - buffers - cached` is what programs use. */
  memory: {
    totalKib: number;
    freeKib: number;
    buffersKib: number;
    cachedKib: number;
  };
}
