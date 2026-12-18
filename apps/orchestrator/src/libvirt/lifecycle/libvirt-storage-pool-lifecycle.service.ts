import { Injectable, Logger } from '@nestjs/common';
import {
  LibvirtError,
  type LibvirtClient,
  type NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  isStoragePoolTargetPath,
  STORAGE_POOL_NAME_PATTERN,
  type LibvirtStoragePoolLifecyclePort,
  type StoragePoolCreateSpec,
  type StoragePoolRef,
  type StorageVolumeRef,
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
export const directoryPoolXml = (spec: StoragePoolCreateSpec): string =>
  `<pool type="dir"><name>${xmlEscape(spec.name)}</name><target><path>${xmlEscape(spec.path)}</path></target></pool>`;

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
