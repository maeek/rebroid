import type { MachineRef } from './libvirt-host';
import type { FieldDeviceKind } from './libvirt-machine-definition';

/** Where a snapshot keeps the guest's memory or a disk's state. */
export type SnapshotLocation = 'internal' | 'external' | 'none';

/** One recovery point of a machine as libvirt keeps it. */
export interface MachineSnapshot {
  name: string;
  description: string | null;
  /** Milliseconds since the epoch; null when libvirt does not say. */
  createdAtMs: number | null;
  /** The machine's state when the snapshot was taken, such as `running`, `shutoff` or `disk-snapshot`. */
  state: string;
  /** The snapshot this one was taken after; null for a first snapshot. */
  parent: string | null;
  /** Whether the machine currently runs from this snapshot's point. */
  current: boolean;
  /** Where the guest's memory is kept: `none` for a snapshot of a stopped machine or of disks only. */
  memory: SnapshotLocation;
  /** The disks the snapshot covers, by target, and where their state is kept. */
  disks: { target: string; location: SnapshotLocation }[];
}

/** What a new snapshot is called and says. */
export interface SnapshotRequest {
  name: string;
  description?: string;
}

/**
 * One part of a machine's stored definition that a revert would change. It
 * names the part and never says its values, which can be secret.
 */
export type SnapshotDefinitionChange =
  | {
      scope: 'device';
      /** The hardware editor's id: `disk:<target>`, `interface:<mac>` or `graphics:<index>`. */
      id: string;
      kind: FieldDeviceKind;
      /** What the revert does: `added` brings back a device the machine no longer has. */
      change: 'added' | 'removed' | 'changed';
      /** The typed fields that differ on a changed device. */
      fields: string[];
      /** Whether a changed device also differs in something no field shows. */
      beyondFields: boolean;
    }
  | {
      scope: 'setting';
      /** `vcpus` and `memoryMiB` for the amounts, or the name of the element that differs. */
      name: string;
    };

export const LIBVIRT_MACHINE_SNAPSHOTS = Symbol('LIBVIRT_MACHINE_SNAPSHOTS');

/**
 * A machine's snapshots. A new snapshot is libvirt's default for the machine:
 * internal to its qcow2 disks, with the guest's memory while it runs. A host
 * whose disks or firmware cannot hold one answers `Unsupported`. Reverting
 * returns the machine to the snapshot's state, running or not; deleting keeps
 * the snapshots taken after it.
 */
export interface LibvirtMachineSnapshotsPort {
  list(ref: MachineRef, signal?: AbortSignal): Promise<MachineSnapshot[]>;
  create(
    ref: MachineRef,
    request: SnapshotRequest,
    signal?: AbortSignal,
  ): Promise<MachineSnapshot>;
  /**
   * What reverting would change in the machine's definition, the stored one
   * and the one it runs with. A snapshot keeps the definition of its time, and
   * a revert brings that back with the disks. Guest addresses, controllers and
   * plain input devices are not compared.
   */
  definitionChanges(
    ref: MachineRef,
    name: string,
    signal?: AbortSignal,
  ): Promise<SnapshotDefinitionChange[]>;
  revert(ref: MachineRef, name: string, signal?: AbortSignal): Promise<void>;
  delete(ref: MachineRef, name: string, signal?: AbortSignal): Promise<void>;
}
