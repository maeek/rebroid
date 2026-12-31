/** One disk's cumulative counters since the machine started. */
export interface MachineDiskStats {
  /** The disk's target device, for example `vda`. */
  target: string;
  readBytes: number | null;
  writeBytes: number | null;
  readRequests: number | null;
  writeRequests: number | null;
}

/** One network interface's cumulative counters since the machine started. */
export interface MachineInterfaceStats {
  /** The host device that carries the interface, for example `vnet0`. */
  target: string;
  receivedBytes: number | null;
  sentBytes: number | null;
  receivedPackets: number | null;
  sentPackets: number | null;
}

/**
 * One sample of a machine's libvirt domain statistics. Every value is a
 * cumulative counter or a gauge the host reported; null when the host does not
 * report it (memory figures need the guest's balloon driver).
 */
export interface MachineStats {
  /** Milliseconds since the epoch, when the sample was taken. */
  sampledAtMs: number;
  /** Total CPU time of all virtual CPUs, in nanoseconds. */
  cpuTimeNs: number | null;
  vcpus: number | null;
  memory: {
    currentBytes: number | null;
    maximumBytes: number | null;
    /** Memory the guest sees. */
    availableBytes: number | null;
    /** Memory the guest uses, from its balloon driver. */
    usedBytes: number | null;
    /** Resident memory of the hypervisor process on the host. */
    residentBytes: number | null;
  };
  disks: MachineDiskStats[];
  interfaces: MachineInterfaceStats[];
}

/** One machine of a sample of them all. */
export interface MachineStatsOfHost {
  uuid: string;
  stats: MachineStats;
}
