import { Inject, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { HostId } from '../../libvirt/contracts/libvirt-host';
import type { StoragePoolSummary } from '../../libvirt/contracts/libvirt-storage';
import {
  LIBVIRT_STORAGE_POOL_LIFECYCLE,
  type LibvirtStoragePoolLifecyclePort,
  type StoragePoolCreateSpec,
  type StoragePoolRef,
  type VolumeUploadSpec,
} from '../../libvirt/contracts/libvirt-storage-pool-lifecycle.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { HostReadStatus } from '../inventory/inventory-read-types';
import type { Caller } from '../scope/caller';

/** The pool read again after an action, with its host's freshness. */
export interface StoragePoolActionResult {
  host: HostReadStatus;
  pool: StoragePoolSummary;
}

export const storagePoolActions = ['activate', 'deactivate'] as const;
export type StoragePoolAction = (typeof storagePoolActions)[number];

/**
 * Changes of a storage pool: activate, deactivate, autostart and removal.
 * For callers with scope `all` (pools are host-level objects); anyone else
 * is refused. Every change is admitted work of kind `vm_change`, so a
 * restore refuses it, and changes of one pool run one at a time. After the
 * libvirt call the host's pools are read again and the snapshot is updated
 * with what was read. Libvirt decides whether an action fits the pool's state
 * (`InvalidState`); a pool must be inactive to be removed.
 */
@Injectable()
export class StoragePoolLifecycleService {
  private readonly queue = new KeyedSerialQueue<string>();

  constructor(
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(LIBVIRT_STORAGE_POOL_LIFECYCLE)
    private readonly lifecycle: LibvirtStoragePoolLifecyclePort,
    private readonly model: InventoryReadModel,
  ) {}

  /**
   * Defines a pool on a host, builds its directory, and applies autostart and
   * start as asked. A name the host already uses is `InvalidState` (409).
   * Creations on one host run one at a time, so two requests cannot both pass
   * the name check.
   */
  async create(
    caller: Caller,
    hostId: string,
    spec: StoragePoolCreateSpec,
    signal?: AbortSignal,
  ): Promise<StoragePoolActionResult> {
    const host = hostId as HostId;
    this.model.listStoragePools(caller, host);
    const { uuid } = await this.admission.admit('vm_change', () =>
      this.queue.run(`${host}/create`, async () => {
        const { pools } = await this.model.readFreshStoragePools(
          caller,
          host,
          signal,
        );
        if (pools.some((pool) => pool.name === spec.name)) {
          throw new LibvirtAdapterError(
            'InvalidState',
            'A storage pool with this name already exists on the host.',
          );
        }
        return this.lifecycle.create(host, spec, signal);
      }),
    );
    const read = await this.model.readFreshStoragePools(caller, host, signal);
    const pool = read.pools.find((candidate) => candidate.uuid === uuid);
    if (!pool) throw new LibvirtAdapterError('NotFound');
    return { host: read.host, pool };
  }

  perform(
    caller: Caller,
    ref: StoragePoolRef,
    action: StoragePoolAction,
    signal?: AbortSignal,
  ): Promise<StoragePoolActionResult> {
    return this.change(caller, ref, signal, (pool) =>
      action === 'activate'
        ? this.lifecycle.activate(pool, signal)
        : this.lifecycle.deactivate(pool, signal),
    );
  }

  setAutostart(
    caller: Caller,
    ref: StoragePoolRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<StoragePoolActionResult> {
    return this.change(caller, ref, signal, (pool) =>
      this.lifecycle.setAutostart(pool, enabled, signal),
    );
  }

  /** Removes an inactive pool's definition. Its volumes' data stays on the host. */
  async remove(
    caller: Caller,
    ref: StoragePoolRef,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus }> {
    const pool = this.canonical(ref);
    this.model.listStoragePools(caller, pool.hostId);
    await this.exclusive(pool, () => this.lifecycle.remove(pool, signal));
    const { host } = await this.model.readFreshStoragePools(
      caller,
      pool.hostId,
      signal,
    );
    return { host };
  }

  /**
   * Deletes a volume of an active pool; its data is deleted from the host.
   * The pool's volumes are read again afterwards, also after a failure, since
   * the call may still have happened.
   */
  async deleteVolume(
    caller: Caller,
    ref: StoragePoolRef,
    name: string,
    signal?: AbortSignal,
  ): Promise<{ host: HostReadStatus }> {
    const pool = this.canonical(ref);
    this.model.listStoragePools(caller, pool.hostId);
    try {
      await this.exclusive(pool, () =>
        this.lifecycle.deleteVolume({ ...pool, name }, signal),
      );
    } catch (error) {
      await this.model
        .readFreshVolumes(caller, pool.hostId, pool.uuid, signal)
        .catch(() => undefined);
      throw error;
    }
    return this.model.readFreshVolumes(caller, pool.hostId, pool.uuid, signal);
  }

  /**
   * Creates a volume in an active pool and fills it from `body`. Admitted as
   * a `vm_change` for as long as the transfer runs, and one change of the
   * pool at a time. The pool must be active and have room for the image;
   * `body` is streamed, never held whole. On failure or abort the partial
   * volume is deleted by the adapter.
   */
  createVolume(
    caller: Caller,
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.writeVolume(caller, ref, spec, undefined, signal);
  }

  uploadVolume(
    caller: Caller,
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.writeVolume(caller, ref, spec, body, signal);
  }

  private async writeVolume(
    caller: Caller,
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    body: Readable | undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    const pool = this.canonical(ref);
    this.model.listStoragePools(caller, pool.hostId);
    await this.exclusive(pool, async () => {
      const { pools } = await this.model.readFreshStoragePools(
        caller,
        pool.hostId,
        signal,
      );
      const read = pools.find((candidate) => candidate.uuid === pool.uuid);
      if (!read) throw new LibvirtAdapterError('NotFound');
      if (read.state === 'inactive') {
        throw new LibvirtAdapterError('InvalidState');
      }
      if (read.availableBytes < spec.sizeBytes) {
        throw new LibvirtAdapterError(
          'InvalidState',
          'The pool does not have enough free space.',
          'insufficient_space',
        );
      }
      if (body) await this.lifecycle.uploadVolume(pool, spec, body, signal);
      else await this.lifecycle.createVolume(pool, spec, signal);
    });
    await this.model
      .readFreshVolumes(caller, pool.hostId, pool.uuid)
      .catch(() => undefined);
  }

  private async change(
    caller: Caller,
    ref: StoragePoolRef,
    signal: AbortSignal | undefined,
    work: (ref: StoragePoolRef) => Promise<void>,
  ): Promise<StoragePoolActionResult> {
    const pool = this.canonical(ref);
    this.model.listStoragePools(caller, pool.hostId);
    await this.exclusive(pool, () => work(pool));
    const { host, pools } = await this.model.readFreshStoragePools(
      caller,
      pool.hostId,
      signal,
    );
    const read = pools.find((candidate) => candidate.uuid === pool.uuid);
    if (!read) throw new LibvirtAdapterError('NotFound');
    return { host, pool: read };
  }

  private canonical(ref: StoragePoolRef): StoragePoolRef {
    return { hostId: ref.hostId as HostId, uuid: ref.uuid.toLowerCase() };
  }

  private exclusive(ref: StoragePoolRef, work: () => Promise<void>) {
    return this.admission.admit('vm_change', () =>
      this.queue.run(`${ref.hostId}/${ref.uuid}`, work),
    );
  }
}
