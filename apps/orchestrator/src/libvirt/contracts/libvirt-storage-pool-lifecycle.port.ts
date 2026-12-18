import type { HostId } from './libvirt-host';

/** Injection token for the storage pool lifecycle port. The adapter binds it with `useExisting`. */
export const LIBVIRT_STORAGE_POOL_LIFECYCLE = Symbol(
  'LIBVIRT_STORAGE_POOL_LIFECYCLE',
);

/** A storage pool is identified by its host and its libvirt UUID. */
export interface StoragePoolRef {
  hostId: HostId;
  uuid: string;
}

/** A pool to define. Only directory pools exist so far. */
export interface StoragePoolCreateSpec {
  /** libvirt's pool name: letters, digits, `.`, `_` and `-`. */
  name: string;
  type: 'dir';
  /** The absolute target directory on the host. */
  path: string;
  /** Whether libvirt starts the pool with its host. */
  autostart: boolean;
  /** Whether the pool is started after it is defined. */
  start: boolean;
}

/** A pool name Rebroid defines: a letter or digit first, then letters, digits, `.`, `_` and `-`, at most 64 characters. */
export const STORAGE_POOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A path libvirt can take as a pool target: absolute, no `..` segment, no control characters. */
export const isStoragePoolTargetPath = (path: string): boolean =>
  path.startsWith('/') &&
  path.length <= 4096 &&
  ![...path].some((char) => {
    const code = char.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  }) &&
  !path.split('/').includes('..');

/** A volume is identified by its pool and its name. */
export interface StorageVolumeRef extends StoragePoolRef {
  name: string;
}

/**
 * Changes a storage pool. Every method fails with a `LibvirtAdapterError`:
 * `NotFound` for an unknown host or pool, `InvalidState` when the pool's state
 * does not allow the action, `Unsupported` when the host cannot do it, and
 * `HostUnavailable`, `ConnectionLost` or `Timeout` when the host cannot be
 * reached. After a `Timeout` or `ConnectionLost` the action may still have
 * happened: read the pool again.
 *
 * Each call has the lifecycle deadline (30 s, queue time included). Aborting
 * the signal only stops the wait; libvirt still finishes the call.
 */
export interface LibvirtStoragePoolLifecyclePort {
  /**
   * Defines a pool, builds its target directory, then applies autostart and
   * start. Answers with the new pool's UUID. A name already in use is
   * `InvalidState`. When a later step fails, the definition is removed again
   * where libvirt allows it.
   */
  create(
    hostId: HostId,
    spec: StoragePoolCreateSpec,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }>;
  /** Starts an inactive pool. */
  activate(ref: StoragePoolRef, signal?: AbortSignal): Promise<void>;
  /** Stops an active pool. Its definition and volumes stay. */
  deactivate(ref: StoragePoolRef, signal?: AbortSignal): Promise<void>;
  /** Sets whether libvirt starts the pool with its host. Does not need the pool to be active. */
  setAutostart(
    ref: StoragePoolRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Removes an inactive pool's definition. The volumes' data is not deleted. */
  remove(ref: StoragePoolRef, signal?: AbortSignal): Promise<void>;
  /**
   * Deletes a volume and its data from the host. The pool must be active
   * (`InvalidState` otherwise); `NotFound` for an unknown volume.
   */
  deleteVolume(ref: StorageVolumeRef, signal?: AbortSignal): Promise<void>;
}
