import { Injectable, Logger } from '@nestjs/common';
import {
  LibvirtError,
  type LibvirtClient,
  type NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  LibvirtStoragePoolLifecyclePort,
  StoragePoolRef,
  StorageVolumeRef,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { parseUuid } from '../inventory/uuid';

const NO_FLAGS = 0;

const logger = new Logger('LibvirtStoragePoolLifecycle');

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
