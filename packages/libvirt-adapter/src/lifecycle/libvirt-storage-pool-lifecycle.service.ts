import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  LibvirtError,
  type LibvirtClient,
  type NonnullStoragePool,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import { adapterLogger } from '../log';
import type { HostCallOptions, HostCalls } from '../connection/host-call';
import {
  libvirtErrorKind,
  mapLibvirtError,
  rawErrorDetail,
} from '../connection/error-mapping';
import { LibvirtAdapterError, mayHaveRun } from '../contracts/libvirt-error';
import {
  isStoragePoolTargetPath,
  STORAGE_POOL_NAME_PATTERN,
  type LibvirtStoragePoolLifecyclePort,
  type StoragePoolCreateSpec,
  type StoragePoolRef,
  type StorageVolumeRef,
  type VolumeUploadSpec,
  volumeUploadFormat,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import { formatUuid, subjectOf, uuidBytes } from '../inventory/uuid';
import type { HostId } from '../contracts/libvirt-host';

const NO_FLAGS = 0;

const logger = adapterLogger('LibvirtStoragePoolLifecycle');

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

/** Making a volume can allocate it, and deleting one can wait for that. */
const VOLUME_DEADLINE_MS = 10 * 60_000;

/** Passes `sizeBytes` bytes on; more or fewer fail the transfer. */
const exactly = (sizeBytes: number) =>
  async function* (body: AsyncIterable<Buffer>) {
    const wrongSize = () =>
      new LibvirtAdapterError(
        'Failed',
        'The upload does not have the size it was announced with.',
      );
    let received = 0;
    for await (const chunk of body) {
      received += chunk.length;
      if (received > sizeBytes) throw wrongSize();
      yield chunk;
    }
    if (received !== sizeBytes) throw wrongSize();
  };

/** libvirt's `virStoragePoolState`: 0 is inactive, anything else is running, building or degraded. */
const POOL_INACTIVE = 0;

type StateRule = 'inactive' | 'active' | null;

type PoolCall = (
  client: LibvirtClient,
  pool: NonnullStoragePool,
  signal: AbortSignal,
) => Promise<unknown>;

const deleteVolumeCall =
  (name: string): PoolCall =>
  async (client, pool, signal) => {
    const { vol } = await client.storageVolLookupByName(
      { pool, name },
      { signal },
    );
    await client.storageVolDelete({ vol, flags: NO_FLAGS }, { signal });
  };

/**
 * `LibvirtStoragePoolLifecyclePort` on the host's lanes. Each action is one
 * call on the `change` lane (30 s deadline): look the pool up by UUID, then
 * make the one libvirt call. A refusal libvirt words as a generic
 * failure becomes `InvalidState` when the pool's state does not fit the
 * action, as for machines.
 */
export class LibvirtStoragePoolLifecycleService implements LibvirtStoragePoolLifecyclePort {
  constructor(private readonly host: HostCalls) {}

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
    return this.host.call(
      {
        procedure: 'storagePoolDefineXml',
        lane: 'change',
        subject: 'pool-create',
        signal,
      },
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
      deleteVolumeCall(ref.name),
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
    const subject = subjectOf(ref.uuid);
    const xml = uploadVolumeXml(spec);
    // The body can fail before the transfer reads it, which then reports it.
    body?.on('error', () => undefined);
    const upload = body && {
      body,
      client: await this.host.openDedicatedClient(signal),
    };
    let sent = false;
    let vol: NonnullStorageVol | undefined;
    try {
      vol = await this.host.call(
        {
          procedure: 'storageVolCreateXml',
          lane: 'long',
          subject,
          signal,
          deadlineMs: VOLUME_DEADLINE_MS,
        },
        async (client, callSignal) => {
          const pool = await this.poolFor(client, ref, spec.name, callSignal);
          sent = true;
          const created = await client.storageVolCreateXml(
            { pool, xml, flags: NO_FLAGS },
            { signal: callSignal },
          );
          return created.vol;
        },
      );
      if (upload) {
        const { stream } = await upload.client.storageVolUpload(
          { vol, offset: 0n, length: 0n, flags: NO_FLAGS },
          { signal },
        );
        await pipeline(upload.body, exactly(spec.sizeBytes), stream, {
          signal,
        });
      }
    } catch (error) {
      // The daemon ends the transfer with its connection, and only then deletes the volume.
      await upload?.client.close();
      if (vol || (sent && (signal?.aborted || mayHaveRun(error)))) {
        await this.discard(ref, spec.name);
      }
      if (signal?.aborted) throw signal.reason;
      if (!(error instanceof LibvirtAdapterError)) {
        logger.warn(
          `Uploading ${spec.name} to host ${ref.hostId} failed: ${rawErrorDetail(error)}`,
        );
      }
      throw mapLibvirtError(error);
    }
    await upload?.client.close();
    await this.refresh(ref, signal);
  }

  /** The active pool a new volume goes into, checked to have no volume of its name. */
  private async poolFor(
    client: LibvirtClient,
    ref: StoragePoolRef,
    volume: string,
    signal: AbortSignal,
  ): Promise<NonnullStoragePool> {
    const { pool } = await client.storagePoolLookupByUuid(
      { uuid: uuidBytes(ref.uuid) },
      { signal },
    );
    const { state } = await client.storagePoolGetInfo({ pool }, { signal });
    if (state === POOL_INACTIVE) throw new LibvirtAdapterError('InvalidState');
    try {
      await client.storageVolLookupByName({ pool, name: volume }, { signal });
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return pool;
      throw error;
    }
    throw new LibvirtAdapterError('InvalidState', undefined, 'volume_exists');
  }

  /** Lets the pool's figures include a new volume. A failure is logged, not thrown. */
  private async refresh(
    ref: StoragePoolRef,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    try {
      await this.act(
        ref,
        'storagePoolRefresh',
        null,
        (client, pool, callSignal) =>
          client.storagePoolRefresh(
            { pool, flags: NO_FLAGS },
            { signal: callSignal },
          ),
        signal,
        { lane: 'long' },
      );
    } catch (error) {
      logger.warn(
        `Could not refresh pool ${ref.uuid} on host ${ref.hostId} after an upload: ${rawErrorDetail(error)}`,
      );
    }
  }

  /**
   * Deletes the partial volume of a failed upload. It waits for the call that
   * made the volume, which may still run, and takes no signal, because the one
   * that ended the upload must not stop the cleanup. A leftover is logged, not
   * thrown.
   */
  private async discard(ref: StoragePoolRef, name: string): Promise<void> {
    try {
      await this.act(
        ref,
        'storageVolDelete',
        null,
        deleteVolumeCall(name),
        undefined,
        { lane: 'long', deadlineMs: VOLUME_DEADLINE_MS },
      );
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return;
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
    on: Pick<HostCallOptions, 'lane' | 'deadlineMs'> = { lane: 'change' },
  ): Promise<void> {
    const uuid = uuidBytes(ref.uuid);
    await this.host.call(
      { procedure, subject: subjectOf(ref.uuid), signal, ...on },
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
