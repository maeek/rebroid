import type { HostId, MachineRef } from './libvirt-host';
import type { HostResources } from './libvirt-host-resources';
import type { MachineDetail } from './libvirt-machine';
import type { MachineStats, MachineStatsOfHost } from './libvirt-machine-stats';
import type { NetworkRef, NetworkSummary } from './libvirt-network';
import type { StoragePoolSummary, VolumeSummary } from './libvirt-storage';
import type { StoragePoolRef } from './libvirt-storage-pool-lifecycle.port';

/** Injection token for the inventory port. */
export const LIBVIRT_INVENTORY = Symbol('LIBVIRT_INVENTORY');

/** Everything a host holds, read together. Machines come with their disks and interfaces. */
export interface HostSnapshot {
  machines: MachineDetail[];
  networks: NetworkSummary[];
  pools: StoragePoolSummary[];
}

/**
 * Reads what a host holds. Every method fails with a `LibvirtAdapterError`:
 * `NotFound` for an unknown host, machine, pool, and `HostUnavailable` while
 * the host is not connected. A machine whose XML cannot be read is still
 * listed, with a `warning`.
 */
export interface LibvirtInventoryPort {
  /**
   * Machines, networks and storage pools of a host in one read, for a full
   * resync of its inventory. It does not wait behind slow calls of other
   * work. Fails like the list methods.
   */
  readHostSnapshot(hostId: HostId, signal?: AbortSignal): Promise<HostSnapshot>;
  /**
   * The host's live CPU and memory. `Unsupported` when the host's driver has
   * no node statistics.
   */
  readHostResources(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostResources>;
  getMachine(ref: MachineRef, signal?: AbortSignal): Promise<MachineDetail>;
  /** The machine's XML without secrets such as console passwords. Never fetched with libvirt's secure flag. */
  getMachineXml(ref: MachineRef, signal?: AbortSignal): Promise<string>;
  /**
   * One sample of the machine's live statistics, or null while it is not
   * active. Counters are cumulative: the caller computes rates between samples.
   */
  getMachineStats(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStats | null>;
  /**
   * One sample of every active machine, in one call. A machine that is busy
   * may lack values. `Timeout` when a machine hangs during the call; the next
   * one goes on without it.
   */
  listMachineStats(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<MachineStatsOfHost[]>;
  listNetworks(hostId: HostId, signal?: AbortSignal): Promise<NetworkSummary[]>;
  /** The network's XML. `NotFound` when the network does not exist. */
  getNetworkXml(ref: NetworkRef, signal?: AbortSignal): Promise<string>;
  listStoragePools(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<StoragePoolSummary[]>;
  /** The pool's stored definition. It names the secret of a remote pool, and never holds its value. */
  getStoragePoolXml(ref: StoragePoolRef, signal?: AbortSignal): Promise<string>;
  /** `NotFound` when the pool does not exist; `InvalidState` when it is not running. */
  listVolumes(
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<VolumeSummary[]>;
}
