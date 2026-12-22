import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  LibvirtAdapterError,
  type MachineRef,
  LIBVIRT_MACHINE_STORAGE,
  type BackupRequest,
  type BlockJob,
  type BlockJobRequest,
  type CheckpointDeleteScope,
  type CheckpointRequest,
  type LibvirtMachineStoragePort,
  type MachineBackup,
  type MachineCheckpoint,
  type MachineJobStats,
  type MachineStorageDisk,
} from '@rebroid/libvirt-adapter/contracts';
import { errorBody } from '../../common/errors/error-body';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type {
  MachineActionContext,
  MachineStorageAction,
} from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

/**
 * Identifies the images a disk reads through. libvirt numbers them again at
 * each start, so an index alone can come to mean another image, and a
 * snapshot puts a new one on top.
 */
const chainRevisionOf = ({ source, backingChain }: MachineStorageDisk) =>
  createHash('sha256')
    .update(JSON.stringify([source, backingChain]))
    .digest('hex');

/**
 * A machine's disks as the storage page shows them, read at once. Parts the
 * host cannot report for the machine's state (a stopped machine has no domain
 * job; a host without checkpoint support has none) are null instead of
 * failing the read.
 */
export interface MachineStorageView {
  disks: (MachineStorageDisk & { chainRevision: string })[];
  checkpoints: MachineCheckpoint[] | null;
  /** The running domain job; null when none runs or the host cannot say. */
  job: MachineJobStats | null;
  /** The running backup; null when none runs. */
  backup: MachineBackup | null;
}

const runningJob = (stats: MachineJobStats) =>
  stats.type === 'bounded' || stats.type === 'unbounded' ? stats : null;

/**
 * A machine's disks and what libvirt does with them while the machine runs:
 * growing a disk, block jobs (pull, rebase, commit, copy), checkpoints,
 * push-mode backups and freezing the guest's filesystems. Administrators
 * only: these change or copy the guest's disks and can write files on the
 * host.
 *
 * Each change is a machine change, queued behind the machine's others and
 * recorded in the activity log. Block jobs and backups keep running after
 * the call returns; read the storage again to follow them.
 */
@Injectable()
export class MachineStorageService {
  constructor(
    @Inject(LIBVIRT_MACHINE_STORAGE)
    private readonly storage: LibvirtMachineStoragePort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
  ) {}

  async read(
    caller: Caller,
    given: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStorageView> {
    const ref = this.assertAdmin(caller, given);
    const [disks, checkpoints, job, backup] = await Promise.all([
      this.storage.listDisks(ref, signal),
      orNull(this.storage.listCheckpoints(ref, signal)),
      orNull(this.storage.jobStats(ref, {}, signal).then(runningJob)),
      orNull(this.storage.backup(ref, signal)),
    ]);
    return {
      disks: disks.map((disk) => ({
        ...disk,
        chainRevision: chainRevisionOf(disk),
      })),
      checkpoints,
      job,
      backup,
    };
  }

  resizeDisk(
    context: MachineActionContext,
    ref: MachineRef,
    target: string,
    bytes: number,
  ): Promise<void> {
    return this.change(context, ref, 'disk-resize', (machine, signal) =>
      this.storage.resizeDisk(machine, target, bytes, signal),
    );
  }

  /**
   * 409 `disk_chain_changed` when `expectedChainRevision` names another chain
   * than the disk has now, so the images the caller chose may be others.
   */
  startBlockJob(
    context: MachineActionContext,
    ref: MachineRef,
    target: string,
    request: BlockJobRequest,
    expectedChainRevision?: string,
  ): Promise<BlockJob | null> {
    return this.change(context, ref, 'block-job', async (machine, signal) => {
      if (expectedChainRevision !== undefined) {
        const disks = await this.storage.listDisks(machine, signal);
        const disk = disks.find((candidate) => candidate.target === target);
        if (!disk) throw new LibvirtAdapterError('NotFound');
        if (chainRevisionOf(disk) !== expectedChainRevision) {
          throw new ConflictException(
            errorBody(
              'disk_chain_changed',
              'The images of the disk changed since they were read.',
            ),
          );
        }
      }
      return this.storage.startBlockJob(machine, target, request, signal);
    });
  }

  /** `pivot` switches a ready copy or active commit over to its new image. */
  endBlockJob(
    context: MachineActionContext,
    ref: MachineRef,
    target: string,
    pivot: boolean,
  ): Promise<void> {
    return this.change(context, ref, 'block-job', (machine, signal) =>
      this.storage.abortBlockJob(machine, target, pivot, signal),
    );
  }

  setBlockJobSpeed(
    context: MachineActionContext,
    ref: MachineRef,
    target: string,
    bandwidthMiBs: number,
  ): Promise<void> {
    return this.change(context, ref, 'block-job', (machine, signal) =>
      this.storage.setBlockJobSpeed(machine, target, bandwidthMiBs, signal),
    );
  }

  createCheckpoint(
    context: MachineActionContext,
    ref: MachineRef,
    request: CheckpointRequest,
  ): Promise<MachineCheckpoint> {
    return this.change(context, ref, 'checkpoint-create', (machine, signal) =>
      this.storage.createCheckpoint(machine, request, signal),
    );
  }

  deleteCheckpoint(
    context: MachineActionContext,
    ref: MachineRef,
    name: string,
    children: CheckpointDeleteScope,
  ): Promise<void> {
    return this.change(context, ref, 'checkpoint-delete', (machine, signal) =>
      this.storage.deleteCheckpoint(machine, name, { children }, signal),
    );
  }

  beginBackup(
    context: MachineActionContext,
    ref: MachineRef,
    request: BackupRequest,
  ): Promise<void> {
    return this.change(context, ref, 'backup', (machine, signal) =>
      this.storage.beginBackup(machine, request, signal),
    );
  }

  /** Cancels the machine's domain job, such as a backup. */
  abortJob(context: MachineActionContext, ref: MachineRef): Promise<void> {
    return this.change(context, ref, 'job-abort', (machine, signal) =>
      this.storage.abortJob(machine, signal),
    );
  }

  /** Answers with how many filesystems were frozen. */
  freezeFilesystems(
    context: MachineActionContext,
    ref: MachineRef,
    mountpoints?: string[],
  ): Promise<number> {
    return this.change(context, ref, 'fs-freeze', (machine, signal) =>
      this.storage.freezeFilesystems(machine, mountpoints, signal),
    );
  }

  /** Answers with how many filesystems were thawed. */
  thawFilesystems(
    context: MachineActionContext,
    ref: MachineRef,
    mountpoints?: string[],
  ): Promise<number> {
    return this.change(context, ref, 'fs-thaw', (machine, signal) =>
      this.storage.thawFilesystems(machine, mountpoints, signal),
    );
  }

  /** Async, so a refused caller gets a rejected promise like every other failure. */
  private async change<T>(
    context: MachineActionContext,
    ref: MachineRef,
    action: MachineStorageAction,
    work: (ref: MachineRef, signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    this.assertAdmin(context.caller, ref);
    return this.lifecycle.runExclusive(context, ref, { action }, work);
  }

  private assertAdmin(caller: Caller, given: MachineRef): MachineRef {
    const ref = { hostId: given.hostId, uuid: given.uuid.toLowerCase() };
    if (caller.scope !== 'all' || !this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return ref;
  }
}

/** A part of the read the host may not offer for this machine. Lost connections still fail the read. */
const orNull = async <T>(read: Promise<T>): Promise<T | null> => {
  try {
    return await read;
  } catch (error) {
    if (
      error instanceof LibvirtAdapterError &&
      (error.kind === 'InvalidState' ||
        error.kind === 'Unsupported' ||
        error.kind === 'NotFound')
    ) {
      return null;
    }
    throw error;
  }
};
