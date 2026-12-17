import type { HostId, MachineRef } from './libvirt-host';
import type { MachineDetail, MachineSummary } from './libvirt-machine';
import type { NetworkSummary } from './libvirt-network';
import type { StoragePoolSummary, VolumeSummary } from './libvirt-storage';

/** Injection token for the inventory port. The adapter binds it with `useExisting`. */
export const LIBVIRT_INVENTORY = Symbol('LIBVIRT_INVENTORY');

/** Options of the list reads. */
export interface InventoryListOptions {
  /**
   * The read is part of a full resync of the host's inventory. The adapter may
   * serve it on a connection kept for quick reads, so it does not wait behind
   * slow calls of other work.
   */
  forResync?: boolean;
}

/**
 * Reads what a host holds. Every method fails with a `LibvirtAdapterError`:
 * `NotFound` for an unknown host, machine, pool, and `HostUnavailable` while
 * the host is not connected. A machine whose XML cannot be read is still
 * listed, with a `warning`.
 */
export interface LibvirtInventoryPort {
  listMachines(
    hostId: HostId,
    signal?: AbortSignal,
    options?: InventoryListOptions,
  ): Promise<MachineSummary[]>;
  getMachine(ref: MachineRef, signal?: AbortSignal): Promise<MachineDetail>;
  /** The machine's XML without secrets such as console passwords. Never fetched with libvirt's secure flag. */
  getMachineXml(ref: MachineRef, signal?: AbortSignal): Promise<string>;
  listNetworks(
    hostId: HostId,
    signal?: AbortSignal,
    options?: InventoryListOptions,
  ): Promise<NetworkSummary[]>;
  listStoragePools(
    hostId: HostId,
    signal?: AbortSignal,
    options?: InventoryListOptions,
  ): Promise<StoragePoolSummary[]>;
  /** `NotFound` when the pool does not exist; `InvalidState` when it is not running. */
  listVolumes(
    hostId: HostId,
    poolUuid: string,
    signal?: AbortSignal,
  ): Promise<VolumeSummary[]>;
}
