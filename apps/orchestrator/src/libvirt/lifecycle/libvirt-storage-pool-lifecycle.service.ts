import { Injectable, Logger } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  LibvirtError,
  type LibvirtClient,
  type NonnullStoragePool,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import {
  libvirtErrorKind,
  mapLibvirtError,
  rawErrorDetail,
} from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  isStoragePoolTargetPath,
  STORAGE_POOL_NAME_PATTERN,
  type LibvirtStoragePoolLifecyclePort,
  type StoragePoolCreateSpec,
  type StoragePoolRef,
  type StorageVolumeRef,
  type VolumeUploadSpec,
  volumeUploadFormat,
  VOLUME_NAME_PATTERN,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { formatUuid, parseUuid } from '../inventory/uuid';
import type { HostId } from '../contracts/libvirt-host';

const NO_FLAGS = 0;

const logger = new Logger('LibvirtStoragePoolLifecycle');

const xmlEscape = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

/** The libvirt XML of a directory pool. Every value is escaped. */
const directoryPoolXml = (spec: StoragePoolCreateSpec): string =>
  `<pool type="dir"><name>${xmlEscape(spec.name)}</name><target><path>${xmlEscape(spec.path)}</path></target></pool>`;

/** The libvirt XML of a volume to upload into. Every value is escaped. */
export const uploadVolumeXml = (spec: VolumeUploadSpec): string => {
  const format = volumeUploadFormat(spec.name);
  if (!format || !Number.isSafeInteger(spec.sizeBytes) || spec.sizeBytes < 1) {
    throw new LibvirtAdapterError('Unsupported');
  }
  return `<volume><name>${xmlEscape(spec.name)}</name><capacity unit="bytes">${spec.sizeBytes}</capacity><allocation unit="bytes">0</allocation><target><format type="${format}"/></target></volume>`;
};

/** libvirt's `virStoragePoolState`: 0 is inactive, anything else is running, building or degraded. */
const POOL_INACTIVE = 0;

type StateRule = 'inactive' | 'active' | null;

type PoolCall = (
  client: LibvirtClient,
  pool: NonnullStoragePool,
  signal: AbortSignal,
) => Promise<unknown>;

/**
 * `LibvirtStoragePoolLifecyclePort` on the host registry's call pool. Each
 * action is one pooled lifecycle call (30 s deadline): look the pool up by
 * UUID, then make the one libvirt call. A refusal libvirt words as a generic
 * failure becomes `InvalidState` when the pool's state does not fit the
 * action, as for machines.
 */
@Injectable()
export class LibvirtStoragePoolLifecycleService implements LibvirtStoragePoolLifecyclePort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  async create(
    hostId: HostId,
    spec: StoragePoolCreateSpec,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }> {
    if (
      spec.type !== 'dir' ||
      !STORAGE_POOL_NAME_PATTERN.test(spec.name) ||
      !isStoragePoolTargetPath(spec.path)
    ) {
      throw new LibvirtAdapterError('Unsupported');
    }
    return this.registry.call(
      hostId,
      { procedure: 'storagePoolDefineXml', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const { pool } = await client.storagePoolDefineXml(
          { xml: directoryPoolXml(spec), flags: NO_FLAGS },
          { signal: callSignal },
        );
        try {
          const options = { signal: callSignal };
          await client.storagePoolBuild({ pool, flags: NO_FLAGS }, options);
          if (spec.autostart) {
            await client.storagePoolSetAutostart(
              { pool, autostart: 1 },
              options,
            );
          }
          if (spec.start) {
            await client.storagePoolCreate({ pool, flags: NO_FLAGS }, options);
          }
        } catch (error) {
          try {
            await client.storagePoolUndefine({ pool });
          } catch (rollback) {
            logger.warn(
              `Could not undefine pool ${spec.name} on host ${hostId} after a failed create: ${rawErrorDetail(rollback)}`,
            );
          }
          throw error;
        }
        return { uuid: formatUuid(pool.uuid) };
      },
    );
  }

  activate(ref: StoragePoolRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'storagePoolCreate',
      'inactive',
      (client, pool, callSignal) =>
        client.storagePoolCreate(
          { pool, flags: NO_FLAGS },
          { signal: callSignal },
        ),
      signal,
    );
  }

  deactivate(ref: StoragePoolRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'storagePoolDestroy',
      'active',
      (client, pool, callSignal) =>
        client.storagePoolDestroy({ pool }, { signal: callSignal }),
      signal,
    );
  }

  setAutostart(
    ref: StoragePoolRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.act(
      ref,
      'storagePoolSetAutostart',
      null,
      (client, pool, callSignal) =>
        client.storagePoolSetAutostart(
          { pool, autostart: enabled ? 1 : 0 },
          { signal: callSignal },
        ),
      signal,
    );
  }

  remove(ref: StoragePoolRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'storagePoolUndefine',
      'inactive',
      (client, pool, callSignal) =>
        client.storagePoolUndefine({ pool }, { signal: callSignal }),
      signal,
    );
  }

  deleteVolume(ref: StorageVolumeRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'storageVolDelete',
      'active',
      async (client, pool, callSignal) => {
        const { vol } = await client.storageVolLookupByName(
          { pool, name: ref.name },
          { signal: callSignal },
        );
        await client.storageVolDelete(
          { vol, flags: NO_FLAGS },
          { signal: callSignal },
        );
      },
      signal,
    );
  }

  createVolume(
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.writeVolume(ref, spec, undefined, signal);
  }

  uploadVolume(
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.writeVolume(ref, spec, body, signal);
  }

  private async writeVolume(
    ref: StoragePoolRef,
    spec: VolumeUploadSpec,
    body: Readable | undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    const uuid = parseUuid(ref.uuid);
    if (!uuid) throw new LibvirtAdapterError('NotFound');
    const xml = uploadVolumeXml(spec);
    if (!VOLUME_NAME_PATTERN.test(spec.name)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    let client: LibvirtClient | undefined;
    let created: NonnullStorageVol | undefined;
    try {
      client = await this.registry
        .connection(ref.hostId)
        .openDedicatedClient(signal);
      const options = { signal };
      const { pool } = await client.storagePoolLookupByUuid({ uuid }, options);
      const { state } = await client.storagePoolGetInfo({ pool }, options);
      if (state === POOL_INACTIVE)
        throw new LibvirtAdapterError('InvalidState');
      const taken = await client
        .storageVolLookupByName({ pool, name: spec.name }, options)
        .then(
          () => true,
          (error: unknown) => {
            if (libvirtErrorKind(error) === 'NotFound') return false;
            throw error;
          },
        );
      if (taken)
        throw new LibvirtAdapterError(
          'InvalidState',
          undefined,
          'volume_exists',
        );
      ({ vol: created } = await client.storageVolCreateXml(
        { pool, xml, flags: NO_FLAGS },
        options,
      ));
      if (body) {
        const { stream } = await client.storageVolUpload(
          { vol: created, offset: 0n, length: 0n, flags: NO_FLAGS },
          options,
        );
        await pipeline(body, stream, { signal });
      }
      created = undefined;
      await client
        .storagePoolRefresh({ pool, flags: NO_FLAGS }, options)
        .catch((error: unknown) =>
          logger.warn(
            `Could not refresh pool ${ref.uuid} on host ${ref.hostId} after an upload: ${rawErrorDetail(error)}`,
          ),
        );
    } catch (error) {
      if (created) await this.discard(client, ref, spec.name, created);
      if (signal?.aborted) throw signal.reason;
      if (!(error instanceof LibvirtAdapterError)) {
        logger.warn(
          `Uploading ${spec.name} to host ${ref.hostId} failed: ${rawErrorDetail(error)}`,
        );
      }
      throw mapLibvirtError(error);
    } finally {
      await client?.close().catch(() => undefined);
    }
  }

  /**
   * Deletes the partial volume of a failed upload: on the upload's own
   * connection, else through the call pool. A leftover is logged, not thrown.
   */
  private async discard(
    client: LibvirtClient | undefined,
    ref: StoragePoolRef,
    name: string,
    vol: NonnullStorageVol,
  ): Promise<void> {
    try {
      // The signal that aborted the upload must not stop the cleanup.
      if (!client) throw new LibvirtAdapterError('ConnectionLost');
      await client.storageVolDelete({ vol, flags: NO_FLAGS });
      return;
    } catch {
      // Fall through to the pool.
    }
    try {
      await this.deleteVolume({ ...ref, name });
    } catch (error) {
      logger.warn(
        `Could not delete the partial volume ${name} on host ${ref.hostId}: ${rawErrorDetail(error)}`,
      );
    }
  }

  private async act(
    ref: StoragePoolRef,
    procedure: string,
    needs: StateRule,
    call: PoolCall,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const uuid = parseUuid(ref.uuid);
    if (!uuid) throw new LibvirtAdapterError('NotFound');
    await this.registry.call(
      ref.hostId,
      { procedure, kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const { pool } = await client.storagePoolLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        try {
          await call(client, pool, callSignal);
        } catch (error) {
          throw await this.classify(
            client,
            pool,
            callSignal,
            ref,
            procedure,
            needs,
            error,
          );
        }
      },
    );
  }

  private async classify(
    client: LibvirtClient,
    pool: NonnullStoragePool,
    signal: AbortSignal,
    ref: StoragePoolRef,
    procedure: string,
    needs: StateRule,
    error: unknown,
  ): Promise<unknown> {
    if (
      !needs ||
      !(error instanceof LibvirtError) ||
      libvirtErrorKind(error) !== 'Failed'
    ) {
      return error;
    }
    try {
      const { state } = await client.storagePoolGetInfo({ pool }, { signal });
      const inactive = state === POOL_INACTIVE;
      if (inactive === (needs === 'inactive')) return error;
    } catch {
      return error;
    }
    logger.warn(
      `${procedure} on host ${ref.hostId} was refused for the pool's state: ${rawErrorDetail(error)}`,
    );
    return new LibvirtAdapterError('InvalidState');
  }
}
