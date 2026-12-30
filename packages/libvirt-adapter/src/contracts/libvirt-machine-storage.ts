import type { MachineRef } from './libvirt-host';
import type { DiskDevice, DiskSource } from './libvirt-machine';

/** What a guest disk target is called: `vda`, `sdb`, `hdc`, `xvda`... */
export const DISK_TARGET_PATTERN = /^[a-z][a-z0-9]{0,31}$/;

/** What a new checkpoint may be called. Existing checkpoints keep whatever name libvirt gave them. */
export const CHECKPOINT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The kind of a block job as libvirt reports it. */
export type BlockJobKind =
  'pull' | 'copy' | 'commit' | 'active-commit' | 'backup' | 'unknown';

/** A block job that runs on one of a machine's disks. */
export interface BlockJob {
  kind: BlockJobKind;
  /**
   * Progress as `current` of `end`, in a unit libvirt picks (bytes on QEMU).
   * Only the ratio is meaningful; `end` may grow while the guest writes.
   */
  current: number;
  end: number;
  /** The speed limit in MiB/s; 0 when the job runs unthrottled. */
  bandwidthMiBs: number;
  /**
   * A `copy` or `active-commit` job has mirrored everything and waits to be
   * ended with `abortBlockJob`: pivot to switch the disk over, or not to
   * keep the original. Read from `current === end`, as `virsh` does.
   */
  ready: boolean;
}

/**
 * One image of a disk's backing chain, from the top image's backing file
 * down. `index` is libvirt's number for the image in the running machine
 * (`vda[index]`); null when the chain comes from the stored definition,
 * which only names images libvirt was told about.
 */
export interface BackingImage {
  index: number | null;
  source: DiskSource;
  /** The image format, such as `qcow2` or `raw`; null when the XML omits it. */
  format: string | null;
}

/**
 * One of a machine's disks with its storage facts. `source` uses the same
 * summary as the machine detail (`MachineDisk.source`): file and block paths,
 * pool volumes by name and network disks by protocol and name, never hosts or
 * credentials. Backing images are summarized the same way.
 */
export interface MachineStorageDisk {
  /** The device name in the guest, such as `vda`. */
  target: string;
  device: DiskDevice;
  /** The bus, such as `virtio` or `sata`; null when the XML omits it. */
  bus: string | null;
  /** Null for an empty drive, such as a CD-ROM without media. */
  source: DiskSource | null;
  /** The top image's format, such as `qcow2` or `raw`; null when the XML omits it. */
  format: string | null;
  readonly: boolean;
  /** The size the guest sees, in bytes; null when the host could not read it. */
  capacityBytes: number | null;
  /** Bytes the image holds on the host. */
  allocationBytes: number | null;
  /** Bytes the image takes on the host's storage. */
  physicalBytes: number | null;
  /**
   * The backing chain below the top image, nearest first. Read from the
   * running machine's XML, where libvirt lists the whole chain; for a
   * machine that is off only what the stored definition names, often nothing.
   */
  backingChain: BackingImage[];
  /** The block job running on this disk; null when none runs or the machine is off. */
  job: BlockJob | null;
}

/**
 * A block job to start on a running machine's disk. `bandwidthMiBs` limits
 * the job's speed in MiB/s; 0 or absent runs it unthrottled.
 *
 * - `pull` copies the whole backing chain into the top image, so the disk no
 *   longer needs a backing file.
 * - `rebase` copies the images above `base` (a `BackingImage.index`) into
 *   the top image and makes `base` its backing file; a null `base` is `pull`.
 * - `commit` merges the images from `top` down to `base` into `base`, which
 *   makes the images between them invalid. `base` and `top` are
 *   `BackingImage.index` values, and `base` is always named: libvirt would
 *   take a missing one as the bottom of the chain. `active` commits the top
 *   image itself, without a `top`; that job then waits, `ready`, to be ended
 *   with `abortBlockJob(..., true)`. An image the chain does not have is
 *   `InvalidState`, a `base` that is not below the start `Unsupported`.
 * - `copy` mirrors the disk to a new image file at an absolute host path,
 *   then waits, `ready`, to be ended with `abortBlockJob`. `shallow` copies
 *   only the top image and keeps the backing chain; `reuseExternal` writes
 *   into a file that already exists instead of creating one.
 */
export type BlockJobRequest =
  | { kind: 'pull'; bandwidthMiBs?: number }
  | { kind: 'rebase'; base: number | null; bandwidthMiBs?: number }
  | {
      kind: 'commit';
      base: number;
      top?: number;
      active: boolean;
      bandwidthMiBs?: number;
    }
  | {
      kind: 'copy';
      destination: { type: 'file'; path: string; format: 'qcow2' | 'raw' };
      shallow: boolean;
      reuseExternal: boolean;
      bandwidthMiBs?: number;
    };

/** libvirt's job types: what a domain job is doing, or how it ended. */
export type MachineJobType =
  'none' | 'bounded' | 'unbounded' | 'completed' | 'failed' | 'cancelled';

/** What a domain job does, as libvirt names it. */
export type MachineJobOperation =
  | 'unknown'
  | 'start'
  | 'save'
  | 'restore'
  | 'migration-in'
  | 'migration-out'
  | 'snapshot'
  | 'snapshot-revert'
  | 'dump'
  | 'backup'
  | 'snapshot-delete';

/**
 * The machine's domain job, such as a backup, a save or a migration. Every
 * figure is null when libvirt does not report it for the job.
 */
export interface MachineJobStats {
  type: MachineJobType;
  operation: MachineJobOperation;
  timeElapsedMs: number | null;
  timeRemainingMs: number | null;
  dataTotalBytes: number | null;
  dataProcessedBytes: number | null;
  dataRemainingBytes: number | null;
  memoryTotalBytes: number | null;
  memoryProcessedBytes: number | null;
  memoryRemainingBytes: number | null;
  diskTotalBytes: number | null;
  diskProcessedBytes: number | null;
  diskRemainingBytes: number | null;
}

/**
 * A checkpoint: the point from which libvirt tracks which blocks of the
 * included disks changed, so a later backup can copy only those.
 */
export interface MachineCheckpoint {
  name: string;
  description: string | null;
  /** Milliseconds since the epoch; null when libvirt does not say. */
  createdAtMs: number | null;
  /** The checkpoint this one was taken after; null for a first checkpoint. */
  parent: string | null;
  /** The disks the checkpoint tracks, by target, with the bitmap libvirt keeps for each. */
  disks: { target: string; bitmap: string | null }[];
}

/**
 * A checkpoint to create. `disks` picks the disks it tracks; absent, libvirt
 * tracks every disk that can hold a bitmap (qcow2). `quiesce` freezes the
 * guest's filesystems through the guest agent while the checkpoint is taken.
 */
export interface CheckpointRequest {
  /** Matches `CHECKPOINT_NAME_PATTERN`. */
  name: string;
  description?: string;
  disks?: { target: string; include: boolean }[];
  quiesce?: boolean;
}

/** What deleting a checkpoint also deletes: nothing else, its descendants as well, or only its descendants. */
export type CheckpointDeleteScope = 'none' | 'children' | 'children-only';

/**
 * A push-mode backup: libvirt writes each included disk to
 * `<destinationDir>/<target>.qcow2` on the machine's host. The directory must
 * exist and the files must not. `incrementalFrom` copies only what changed
 * since that checkpoint; `checkpointName` creates a checkpoint together with
 * the backup, the base of the next incremental one.
 */
export interface BackupRequest {
  disks: { target: string; include: boolean }[];
  /** An absolute host path without `..` segments. */
  destinationDir: string;
  incrementalFrom?: string;
  /** Matches `CHECKPOINT_NAME_PATTERN`. */
  checkpointName?: string;
  format: 'qcow2';
}

/** The backup job running on a machine, as libvirt describes it. */
export interface MachineBackup {
  mode: 'push' | 'pull' | 'unknown';
  /** The checkpoint an incremental backup starts from; null for a full backup. */
  incremental: string | null;
  disks: {
    target: string;
    included: boolean;
    /** The host file a push backup writes, as the request named it; null otherwise. */
    destination: string | null;
    format: string | null;
  }[];
}

/**
 * What a CD drive holds from now on. A null `volume` empties it. A null
 * `target` is for a machine without a drive: it adds one, unless one that was
 * added before waits for the next start, and needs a `volume`.
 */
export interface MediaChange {
  /** The drive's name in the guest, such as `sda`. */
  target: string | null;
  volume: { poolUuid: string; volume: string } | null;
}

export interface MediaOutcome {
  /** `next-start`: the running machine has no such drive yet. */
  appliesAt: 'now' | 'next-start';
}

export const LIBVIRT_MACHINE_STORAGE = Symbol('LIBVIRT_MACHINE_STORAGE');

/**
 * A machine's disks and the libvirt operations on them: block jobs, resizing,
 * write thresholds, the domain job, checkpoints, push-mode backups and
 * filesystem freezing through the guest agent.
 *
 * Every method fails with a `LibvirtAdapterError`: `NotFound` for an unknown
 * host, machine, disk target or checkpoint; `InvalidState` when the machine's
 * state does not allow the action (block jobs, resizing and thresholds need a
 * running machine; another job may already hold the disk) or the guest agent
 * does not answer; `Unsupported` for a request this adapter refuses (a bad
 * target, name, path or bandwidth) or the host cannot do; and
 * `HostUnavailable`, `ConnectionLost` or `Timeout` when the host cannot be
 * reached. After a `Timeout` or `ConnectionLost` the action may still have
 * happened: read again. Aborting the signal only stops the wait.
 */
export interface LibvirtMachineStoragePort {
  /** The machine's disks in definition order, with sizes, backing chain and running block job. */
  listDisks(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStorageDisk[]>;
  /**
   * Grows a running machine's disk to `bytes`. Smaller than the current
   * capacity is refused with `InvalidState`; the same size changes nothing.
   * A machine that is off is `InvalidState`: libvirt resizes only the disks
   * of a running machine (resize the volume itself instead).
   */
  resizeDisk(
    ref: MachineRef,
    target: string,
    bytes: number,
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * Changes the disc in a CD drive, in the running machine at once and in the
   * stored definition. A missing pool or volume, and a drive that is no CD
   * drive, are `NotFound`. `InvalidState` with `reason: 'media_locked'` when
   * the guest does not let go of the disc in the drive; nothing changed then.
   * The machine still starts after the volume is deleted.
   */
  setMedia(
    ref: MachineRef,
    change: MediaChange,
    signal?: AbortSignal,
  ): Promise<MediaOutcome>;
  /** Starts a block job and answers with its first progress; null when it already ended. */
  startBlockJob(
    ref: MachineRef,
    target: string,
    request: BlockJobRequest,
    signal?: AbortSignal,
  ): Promise<BlockJob | null>;
  /**
   * Ends a disk's block job. `pivot` switches a `ready` copy or active commit
   * over to the new image; without it the disk stays on its original image.
   */
  abortBlockJob(
    ref: MachineRef,
    target: string,
    pivot: boolean,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Changes a running block job's speed limit; 0 removes it. */
  setBlockJobSpeed(
    ref: MachineRef,
    target: string,
    bandwidthMiBs: number,
    signal?: AbortSignal,
  ): Promise<void>;
  /** The domain job; `completed` reads the last finished one instead of the running one. */
  jobStats(
    ref: MachineRef,
    options?: { completed?: boolean },
    signal?: AbortSignal,
  ): Promise<MachineJobStats>;
  /** Aborts the domain job, such as a backup. */
  abortJob(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** The machine's checkpoints, newest first. */
  listCheckpoints(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineCheckpoint[]>;
  createCheckpoint(
    ref: MachineRef,
    request: CheckpointRequest,
    signal?: AbortSignal,
  ): Promise<MachineCheckpoint>;
  deleteCheckpoint(
    ref: MachineRef,
    name: string,
    options?: { children?: CheckpointDeleteScope },
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * Starts a push-mode backup job and returns once libvirt accepted it.
   * Follow it with `jobStats`; `abortJob` cancels it.
   */
  beginBackup(
    ref: MachineRef,
    request: BackupRequest,
    signal?: AbortSignal,
  ): Promise<void>;
  /** The running backup job; null when the machine runs none. */
  backup(ref: MachineRef, signal?: AbortSignal): Promise<MachineBackup | null>;
  /**
   * Freezes the guest's filesystems through the guest agent, or only those
   * at `mountpoints`. Answers with how many were frozen. Thaw them soon: a
   * frozen guest blocks every write.
   */
  freezeFilesystems(
    ref: MachineRef,
    mountpoints?: string[],
    signal?: AbortSignal,
  ): Promise<number>;
  /** Thaws filesystems frozen by `freezeFilesystems`. Answers with how many were thawed. */
  thawFilesystems(
    ref: MachineRef,
    mountpoints?: string[],
    signal?: AbortSignal,
  ): Promise<number>;
}
