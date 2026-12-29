import type { HostId } from './libvirt-host';
import type { InventoryWarning } from './libvirt-inventory-warning';

export type MachineState =
  | 'running'
  | 'blocked'
  | 'paused'
  | 'shutting-down'
  | 'shutoff'
  | 'crashed'
  | 'suspended'
  | 'unknown';

/**
 * Why a machine is in its state, such as `io-error` for a paused machine or
 * `destroyed` for a shut off one. `unknown` when libvirt gives no reason or
 * one this version does not know.
 */
export type MachineStateReason =
  | 'unknown'
  | 'booted'
  | 'migrated'
  | 'restored'
  | 'from-snapshot'
  | 'unpaused'
  | 'migration-canceled'
  | 'save-canceled'
  | 'wakeup'
  | 'crashed'
  | 'postcopy'
  | 'postcopy-failed'
  | 'user'
  | 'migration'
  | 'save'
  | 'dump'
  | 'io-error'
  | 'watchdog'
  | 'shutting-down'
  | 'snapshot'
  | 'starting-up'
  | 'api-error'
  | 'shutdown'
  | 'destroyed'
  | 'failed'
  | 'daemon'
  | 'panicked';

export interface MachineFirmware {
  type: 'bios' | 'uefi';
  /** Whether the machine boots with UEFI Secure Boot enabled. */
  secureBoot: boolean;
}

/** What a machine's disk is, as libvirt calls it. */
export type DiskDevice = 'disk' | 'cdrom' | 'floppy' | 'lun';

/** Where a disk's data lives. `other` is a source this version does not summarize. */
export type DiskSource =
  | { kind: 'file'; path: string }
  | { kind: 'block'; path: string }
  | { kind: 'directory'; path: string }
  /** A volume of a storage pool, named by the pool's name as libvirt writes it in the XML. */
  | { kind: 'volume'; pool: string; volume: string }
  | { kind: 'network'; protocol: string; name: string | null }
  | { kind: 'other' };

export interface MachineDisk {
  /** The device name in the guest, such as `vda`. */
  target: string;
  /** The bus, such as `virtio` or `sata`; null when the XML omits it. */
  bus: string | null;
  device: DiskDevice;
  /** Null for an empty drive, such as a CD-ROM without media. */
  source: DiskSource | null;
}

/** What a network interface connects to. */
export type NetworkAttachment =
  | { kind: 'network'; network: string }
  | { kind: 'bridge'; bridge: string }
  | { kind: 'direct'; device: string }
  /** Any other interface type, such as `user` or `ethernet`, by libvirt's name. */
  | { kind: 'other'; type: string };

export interface MachineInterface {
  mac: string;
  /** The device model, such as `virtio`; null when the XML omits it. */
  model: string | null;
  attachment: NetworkAttachment;
}

/** How a graphics device accepts clients. */
export type GraphicsListen =
  | { kind: 'address'; address: string; port: number | null }
  | { kind: 'socket'; path: string | null }
  | { kind: 'network'; network: string }
  | { kind: 'none' };

export interface MachineGraphics {
  /** `vnc`, `spice` and so on, as libvirt names it. */
  type: string;
  listen: GraphicsListen;
}

export interface MachineSummary {
  hostId: HostId;
  uuid: string;
  name: string;
  state: MachineState;
  stateReason: MachineStateReason;
  /** From the XML; null when it could not be read (see `warning`). */
  vcpus: number | null;
  /** The configured maximum memory in bytes; null when the XML could not be read. */
  memoryBytes: number | null;
  firmware: MachineFirmware | null;
  /** The libosinfo id from the XML's metadata; null when none is recorded. */
  osId: string | null;
  autostart: boolean;
  /** False for a transient machine, which disappears when it stops. */
  persistent: boolean;
  /**
   * True while it runs with other settings than its next start has. Left out
   * when both are the same or could not be compared, and by older agents.
   */
  restartNeeded?: boolean;
  warning?: InventoryWarning;
}

export interface MachineDetail extends MachineSummary {
  disks: MachineDisk[];
  interfaces: MachineInterface[];
  graphics: MachineGraphics[];
}

/** The summary fields of a machine, dropping a detail's disks, interfaces and graphics. */
export const summaryOf = (
  machine: MachineSummary | MachineDetail,
): MachineSummary => {
  const { hostId, uuid, name, state, stateReason, vcpus, memoryBytes } =
    machine;
  const { firmware, osId, autostart, persistent } = machine;
  const { restartNeeded, warning } = machine;
  return {
    hostId,
    uuid,
    name,
    state,
    stateReason,
    vcpus,
    memoryBytes,
    firmware,
    osId,
    autostart,
    persistent,
    ...(restartNeeded ? { restartNeeded } : {}),
    ...(warning ? { warning } : {}),
  };
};
