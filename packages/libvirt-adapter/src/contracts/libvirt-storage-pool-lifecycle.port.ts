import type { Readable } from 'node:stream';
import type { HostId } from './libvirt-host';

/** Injection token for the storage pool lifecycle port. */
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

/** The image formats an upload can create, by the file extension of the volume name. */
export type VolumeUploadFormat = 'qcow2' | 'raw' | 'iso';

const uploadExtensions: Readonly<Record<string, VolumeUploadFormat>> = {
  qcow2: 'qcow2',
  raw: 'raw',
  img: 'raw',
  iso: 'iso',
};

/** A volume name Rebroid creates: a letter or digit first, then letters, digits, `.`, `_` and `-`, at most 128 characters. */
export const VOLUME_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Whether a volume or network that exists on a host can have this name. Other tools make them too, with spaces, colons
 * or other alphabets, so this refuses only what is no name or could not be written into XML.
 */
export const isExistingObjectName = (name: string): boolean =>
  name.trim() !== '' &&
  name.length <= 255 &&
  name !== '.' &&
  name !== '..' &&
  !/[/\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(name);

/** The largest image an upload accepts: 512 GiB. */
export const MAX_VOLUME_UPLOAD_BYTES = 512 * 1024 ** 3;

/**
 * The format of an uploaded volume, from its name: `.qcow2`, `.raw` and
 * `.img` (raw) or `.iso`. Null for a name that is unsafe or has another
 * extension.
 */
export const volumeUploadFormat = (name: string): VolumeUploadFormat | null => {
  if (!VOLUME_NAME_PATTERN.test(name) || name.includes('..')) return null;
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return name.includes('.') ? (uploadExtensions[extension] ?? null) : null;
};

/** A volume to create and fill from an upload. */
export interface VolumeUploadSpec {
  /** A name `volumeUploadFormat` accepts. */
  name: string;
  /** The exact byte length of the body; it becomes the volume's capacity. */
  sizeBytes: number;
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
  /**
   * Creates an empty volume of the spec's name and capacity in an active pool,
   * within 10 minutes. A name the pool already uses is `InvalidState`, as is an
   * inactive pool; an unknown pool is `NotFound`.
   */
  createVolume(
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * Creates the volume and streams `body` into it on a connection of its own;
   * a third upload of a host waits for one of the two before it. The body is
   * never buffered whole and must have exactly `sizeBytes` bytes. When the
   * upload fails or `signal` aborts, the partial volume is deleted again (best
   * effort). Has no deadline of its own: the caller's signal ends it.
   */
  uploadVolume(
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void>;
}
