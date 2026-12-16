import type { HostId } from './libvirt-host';
import type { InventoryWarning } from './libvirt-inventory-warning';

export type StoragePoolType =
  | 'dir'
  | 'fs'
  | 'netfs'
  | 'logical'
  | 'disk'
  | 'iscsi'
  | 'iscsi-direct'
  | 'scsi'
  | 'mpath'
  | 'rbd'
  | 'gluster'
  | 'zfs'
  | 'vstorage'
  /** A type this version does not know. */
  | 'other';

export type StoragePoolState =
  'inactive' | 'building' | 'running' | 'degraded' | 'inaccessible';

export interface StoragePoolSummary {
  hostId: HostId;
  uuid: string;
  name: string;
  state: StoragePoolState;
  autostart: boolean;
  capacityBytes: number;
  allocationBytes: number;
  availableBytes: number;
  /** From the XML; null when it could not be read (see `warning`). */
  type: StoragePoolType | null;
  /** The target path; null for pools without one, such as `rbd`. */
  path: string | null;
  warning?: InventoryWarning;
}

/** A volume is identified by its pool's UUID and its name. */
export interface VolumeSummary {
  hostId: HostId;
  poolUuid: string;
  name: string;
  /** The image format, such as `qcow2`; null when the XML has none or could not be read. */
  format: string | null;
  /** From the XML; null when it could not be read (see `warning`). */
  capacityBytes: number | null;
  allocationBytes: number | null;
  warning?: InventoryWarning;
}
