import type { MachineRef } from './libvirt-host';
import type { DefinitionDifference } from './libvirt-machine-definition';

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
  ): Promise<DefinitionDifference[]>;
  revert(ref: MachineRef, name: string, signal?: AbortSignal): Promise<void>;
  delete(ref: MachineRef, name: string, signal?: AbortSignal): Promise<void>;
}
