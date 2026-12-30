import {
  DomainBlockJobAbortFlags,
  DomainBlockResizeFlags,
  DomainCheckpointCreateFlags,
  DomainCheckpointXMLFlags,
  DomainGetJobStatsFlags,
  DomainModificationImpact,
  DomainXMLFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullDomainCheckpoint,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import { rawErrorDetail } from '../connection/error-mapping';
import type {
  HostCallFunction,
  HostCallOptions,
  HostCalls,
} from '../connection/host-call';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  BackupRequest,
  BlockJob,
  BlockJobRequest,
  CheckpointDeleteScope,
  CheckpointRequest,
  LibvirtMachineStoragePort,
  MachineBackup,
  MachineCheckpoint,
  MachineJobStats,
  MachineStorageDisk,
  MediaChange,
  MediaOutcome,
} from '../contracts/libvirt-machine-storage';
import { domainXml, readDomainXml } from '../inventory/domain-xml';
import { domainHandle } from '../inventory/handles';
import {
  READ_CONCURRENCY,
  hasCode,
  optionalRead,
  together,
  xmlReader,
} from '../inventory/read-calls';
import { subjectOf, uuidBytes } from '../inventory/uuid';
import {
  bandwidthArg,
  blockCommitFlags,
  blockCopyFlags,
  blockCopyParams,
  blockJobOf,
  bytesArg,
  chainImageArg,
  checkpointDeleteFlags,
  jobStatsOf,
} from './storage-params';
import {
  type DriveMedia,
  newDriveXml,
  waitingDriveOf,
  withMedia,
} from './media-xml';
import {
  assertCheckpointReference,
  assertDiskTarget,
  backupOf,
  backupRequestXml,
  blockCopyDestinationXml,
  byCheckpointAge,
  checkpointOf,
  checkpointRequestXml,
  domainDisksOf,
  type DomainDisk,
} from './storage-xml';

const logger = adapterLogger('LibvirtMachineStorage');

/** Domain and checkpoint XML is read without `SECURE`, so console passwords never reach a result. */
const publicXml = 0;

/** Ending a block job waits until libvirt has pivoted or cancelled it. */
const blockJobEndDeadlineMs = 2 * 60_000;

/** Calls that go through the guest agent, or create files and bitmaps on the host. */
const slowDeadlineMs = 60_000;

/** The most mountpoints one freeze or thaw names. */
const MAX_MOUNTPOINTS = 256;

/** Errors that mean the host cannot answer this read, not that the call failed. */
const unavailableCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_NO_SUPPORT,
  ErrorNumber.ERR_OPERATION_INVALID,
  ErrorNumber.ERR_ARGUMENT_UNSUPPORTED,
  ErrorNumber.ERR_OPERATION_UNSUPPORTED,
  ErrorNumber.ERR_OPERATION_FAILED,
  ErrorNumber.ERR_INVALID_ARG,
]);

/** The guest agent is configured but does not answer. */
const agentCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_AGENT_UNRESPONSIVE,
  ErrorNumber.ERR_AGENT_UNSYNCED,
  ErrorNumber.ERR_AGENT_COMMAND_TIMEOUT,
  ErrorNumber.ERR_AGENT_COMMAND_FAILED,
]);

/** Checkpoint and backup lookups the shared mapping does not know as `NotFound`. */
const notFoundCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_NO_DOMAIN_CHECKPOINT,
  ErrorNumber.ERR_NO_DOMAIN_BACKUP,
]);

const optional = optionalRead(hasCode(unavailableCodes));

const parsed = xmlReader(logger, 'XML from libvirt could not be read.');

/**
 * The libvirt errors this port reads more precisely than the shared mapping:
 * a missing checkpoint or backup is `NotFound`, and for guest-agent calls a
 * silent agent is `InvalidState` and a machine without an agent channel
 * `Unsupported`, each with its own safe message. The raw detail is logged
 * here because an adapter error passes the call wrapper unlogged.
 */
const refined = (
  error: unknown,
  procedure: string,
  agent: boolean,
): unknown => {
  if (!(error instanceof LibvirtError)) return error;
  let mapped: LibvirtAdapterError | null = null;
  if (notFoundCodes.has(error.code)) {
    mapped = new LibvirtAdapterError('NotFound');
  } else if (agentCodes.has(error.code)) {
    mapped = new LibvirtAdapterError(
      'InvalidState',
      'The guest agent did not answer.',
    );
  } else if (agent && error.code === ErrorNumber.ERR_ARGUMENT_UNSUPPORTED) {
    mapped = new LibvirtAdapterError(
      'Unsupported',
      'The machine has no guest agent channel.',
    );
  }
  if (!mapped) return error;
  logger.warn(`${procedure} failed (${mapped.kind}): ${rawErrorDetail(error)}`);
  return mapped;
};

/** How QEMU and libvirt say that the guest keeps the tray closed. */
const lockedTrayCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_INTERNAL_ERROR,
  ErrorNumber.ERR_OPERATION_FAILED,
  ErrorNumber.ERR_OPERATION_TIMEOUT,
]);

/** A drive's disc can fail to change for other reasons too, so only an error about the tray counts. */
const mediaError = (error: unknown): unknown => {
  if (
    !(error instanceof LibvirtError) ||
    !lockedTrayCodes.has(error.code) ||
    !/tray/i.test(error.message)
  )
    return error;
  logger.warn(`A disc could not be changed: ${rawErrorDetail(error)}`);
  return new LibvirtAdapterError('InvalidState', undefined, 'media_locked');
};

/** Mountpoints in the guest: absolute paths without control characters. */
const mountpointsArg = (mountpoints: readonly string[] | undefined) => {
  const list = [...(mountpoints ?? [])];
  const valid =
    list.length <= MAX_MOUNTPOINTS &&
    list.every(
      (path) =>
        path.startsWith('/') &&
        path.length <= 4096 &&
        ![...path].some((char) => {
          const code = char.charCodeAt(0);
          return code < 0x20 || code === 0x7f;
        }),
    );
  if (!valid) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The mountpoints are not valid.',
    );
  }
  return list;
};

/** One block-job call with its arguments, validated before the host is asked. */
type BlockJobCall =
  | { procedure: 'domainBlockPull'; bandwidth: bigint }
  | {
      procedure: 'domainBlockRebase';
      base: string | null;
      bandwidth: bigint;
    }
  | {
      procedure: 'domainBlockCommit';
      base: string;
      top: string | null;
      bandwidth: bigint;
      flags: number;
    }
  | {
      procedure: 'domainBlockCopy';
      destxml: string;
      params: TypedParam[];
      flags: number;
    };

/** Where a commit starts: null, libvirt's word for the active image, or one backing image. */
const commitTopArg = (
  target: string,
  { active, top }: Extract<BlockJobRequest, { kind: 'commit' }>,
): string | null => {
  if (active && top === undefined) return null;
  if (!active && top !== undefined) return chainImageArg(target, top);
  throw new LibvirtAdapterError(
    'Unsupported',
    'A commit starts from the active image or from one backing image.',
  );
};

const blockJobCallOf = (
  target: string,
  request: BlockJobRequest,
): BlockJobCall => {
  switch (request.kind) {
    case 'pull':
      return {
        procedure: 'domainBlockPull',
        bandwidth: bandwidthArg(request.bandwidthMiBs),
      };
    case 'rebase':
      return {
        procedure: 'domainBlockRebase',
        base:
          request.base === null ? null : chainImageArg(target, request.base),
        bandwidth: bandwidthArg(request.bandwidthMiBs),
      };
    case 'commit':
      return {
        procedure: 'domainBlockCommit',
        base: chainImageArg(target, request.base),
        top: commitTopArg(target, request),
        bandwidth: bandwidthArg(request.bandwidthMiBs),
        flags: blockCommitFlags(request.active),
      };
    case 'copy':
      if (request.destination.type !== 'file') {
        throw new LibvirtAdapterError('Unsupported');
      }
      return {
        procedure: 'domainBlockCopy',
        destxml: blockCopyDestinationXml(request.destination),
        params: blockCopyParams(request.bandwidthMiBs),
        flags: blockCopyFlags(request),
      };
    default:
      throw new LibvirtAdapterError('Unsupported');
  }
};

interface Loaded {
  dom: NonnullDomain;
  running: boolean;
  /** The disks of the XML the machine runs with, or of its stored one while it is off. */
  disks: DomainDisk[];
}

/** The disk named `target`; `NotFound` when the machine has none. */
const diskOf = (loaded: Loaded, target: string): DomainDisk => {
  const disk = loaded.disks.find((candidate) => candidate.target === target);
  if (!disk) throw new LibvirtAdapterError('NotFound');
  return disk;
};

/** `NotFound` unless every selected target is one of the machine's disks. */
const assertDisksExist = (
  loaded: Loaded,
  disks: readonly { target: string }[] | undefined,
): void => {
  for (const { target } of disks ?? []) diskOf(loaded, target);
};

/** How far below the active image the disk has the image `index`, from 0; `InvalidState` when it has none. */
const chainPosition = ({ backingChain }: DomainDisk, index: number): number => {
  const position = backingChain.findIndex((image) => image.index === index);
  if (position >= 0) return position;
  throw new LibvirtAdapterError(
    'InvalidState',
    'The disk does not have that backing image.',
  );
};

/**
 * Refuses a job whose images are not where the request needs them in the
 * chain the machine runs with. Only the position says which image is below
 * another: libvirt's numbers can be in any order.
 */
const assertChainImages = (disk: DomainDisk, request: BlockJobRequest) => {
  if (request.kind === 'rebase' && request.base !== null)
    chainPosition(disk, request.base);
  if (request.kind !== 'commit') return;
  const top = request.top === undefined ? -1 : chainPosition(disk, request.top);
  if (chainPosition(disk, request.base) <= top) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'An image can only be merged into one below it.',
    );
  }
};

const assertRunning = (loaded: Loaded): void => {
  if (!loaded.running) throw new LibvirtAdapterError('InvalidState');
};

/**
 * `LibvirtMachineStoragePort` on the host's lanes. Reads run on `read`, and on
 * `slow` where they wait for QEMU; anything that changes a disk, a job or a
 * checkpoint runs on `change`, and ending a block job on `long`. A call that names a disk first looks the machine up and
 * reads its XML, in one round trip, so an unknown disk target is `NotFound`
 * before libvirt is asked.
 */
export class LibvirtMachineStorageService implements LibvirtMachineStoragePort {
  constructor(private readonly host: HostCalls) {}

  async listDisks(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStorageDisk[]> {
    return this.run(
      ref,
      { procedure: 'domainGetBlockInfo', lane: 'read', signal },
      async (client, callSignal, slow) => {
        const loaded = await this.load(client, ref, callSignal, readDomainXml);
        const { dom, running } = loaded;
        return pLimit(READ_CONCURRENCY).map(
          loaded.disks,
          async (disk): Promise<MachineStorageDisk> => {
            const path = disk.target;
            const [info, job] = await together([
              disk.source
                ? optional(() =>
                    slow((on, signal) =>
                      on.domainGetBlockInfo(
                        { dom, path, flags: 0 },
                        { signal },
                      ),
                    ),
                  )
                : null,
              running && disk.source
                ? optional(() =>
                    slow((on, signal) =>
                      on.domainGetBlockJobInfo(
                        { dom, path, flags: 0 },
                        { signal },
                      ),
                    ),
                  )
                : null,
            ]);
            return {
              ...disk,
              capacityBytes: info ? Number(info.capacity) : null,
              allocationBytes: info ? Number(info.allocation) : null,
              physicalBytes: info ? Number(info.physical) : null,
              job: job ? blockJobOf(job) : null,
            };
          },
        );
      },
    );
  }

  async resizeDisk(
    ref: MachineRef,
    target: string,
    bytes: number,
    signal?: AbortSignal,
  ): Promise<void> {
    assertDiskTarget(target);
    const size = bytesArg(bytes, 1);
    await this.run(
      ref,
      { procedure: 'domainBlockResize', lane: 'change', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const loaded = await this.load(client, ref, callSignal);
        const disk = diskOf(loaded, target);
        assertRunning(loaded);
        if (!disk.source || disk.readonly || disk.device !== 'disk') {
          throw new LibvirtAdapterError('Unsupported');
        }
        const { dom } = loaded;
        const { capacity } = await client.domainGetBlockInfo(
          { dom, path: target, flags: 0 },
          options,
        );
        if (size < capacity) {
          throw new LibvirtAdapterError(
            'InvalidState',
            'A disk can only grow: the new size is smaller than the current one.',
          );
        }
        if (size === capacity) return;
        await client.domainBlockResize(
          { dom, disk: target, size, flags: DomainBlockResizeFlags.BYTES },
          options,
        );
      },
    );
  }

  async setMedia(
    ref: MachineRef,
    { target, volume }: MediaChange,
    signal?: AbortSignal,
  ): Promise<MediaOutcome> {
    if (target !== null) assertDiskTarget(target);
    else if (!volume) throw new LibvirtAdapterError('Unsupported');
    return this.run(
      ref,
      {
        procedure: 'domainUpdateDeviceFlags',
        lane: 'change',
        deadlineMs: slowDeadlineMs,
        signal,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const media = volume && (await this.media(client, volume, callSignal));
        const { dom } = await client.domainLookupByUuid(
          { uuid: uuidBytes(ref.uuid) },
          options,
        );
        const running = dom.id >= 0;
        const { persistent } = await client.domainIsPersistent(
          { dom },
          options,
        );
        const stored =
          persistent === 0
            ? null
            : await domainXml(
                client,
                { dom, flags: DomainXMLFlags.INACTIVE },
                callSignal,
              );
        const live = running
          ? await domainXml(client, { dom, flags: publicXml }, callSignal)
          : null;
        // A drive added before waits for the next start, so it takes the disc.
        const drive =
          target ??
          (stored && live && parsed(() => waitingDriveOf(stored, live)));
        if (drive === null) {
          // Only a USB drive could be added to a running machine.
          if (!stored || !media) throw new LibvirtAdapterError('Unsupported');
          const xml = parsed(() => newDriveXml(stored, media));
          await client.domainAttachDeviceFlags(
            { dom, xml, flags: DomainModificationImpact.CONFIG },
            options,
          );
          return { appliesAt: running ? 'next-start' : 'now' };
        }
        const drives = parsed(() => ({
          live: live && withMedia(live, drive, media),
          stored: stored && withMedia(stored, drive, media),
        }));
        if (!drives.live && !drives.stored)
          throw new LibvirtAdapterError('NotFound');
        if (drives.live) {
          await client
            .domainUpdateDeviceFlags(
              { dom, xml: drives.live, flags: DomainModificationImpact.LIVE },
              options,
            )
            .catch((error: unknown) => {
              throw mediaError(error);
            });
        }
        if (drives.stored) {
          await client.domainUpdateDeviceFlags(
            { dom, xml: drives.stored, flags: DomainModificationImpact.CONFIG },
            options,
          );
        }
        return { appliesAt: running && !drives.live ? 'next-start' : 'now' };
      },
    );
  }

  /** The name of the volume's pool, once both are known to exist. */
  private async media(
    client: LibvirtClient,
    { poolUuid, volume }: NonNullable<MediaChange['volume']>,
    signal: AbortSignal,
  ): Promise<DriveMedia> {
    const { pool } = await client.storagePoolLookupByUuid(
      { uuid: uuidBytes(poolUuid) },
      { signal },
    );
    await client.storageVolLookupByName({ pool, name: volume }, { signal });
    return { pool: pool.name, volume };
  }

  async startBlockJob(
    ref: MachineRef,
    target: string,
    request: BlockJobRequest,
    signal?: AbortSignal,
  ): Promise<BlockJob | null> {
    assertDiskTarget(target);
    const call = blockJobCallOf(target, request);
    return this.run(
      ref,
      { procedure: call.procedure, lane: 'change', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const loaded = await this.load(client, ref, callSignal);
        const disk = diskOf(loaded, target);
        assertRunning(loaded);
        assertChainImages(disk, request);
        const { dom } = loaded;
        const path = target;
        switch (call.procedure) {
          case 'domainBlockPull':
            await client.domainBlockPull(
              { dom, path, bandwidth: call.bandwidth, flags: 0 },
              options,
            );
            break;
          case 'domainBlockRebase':
            await client.domainBlockRebase(
              {
                dom,
                path,
                base: call.base,
                bandwidth: call.bandwidth,
                flags: 0,
              },
              options,
            );
            break;
          case 'domainBlockCommit':
            await client.domainBlockCommit(
              {
                dom,
                disk: path,
                base: call.base,
                top: call.top,
                bandwidth: call.bandwidth,
                flags: call.flags,
              },
              options,
            );
            break;
          case 'domainBlockCopy':
            await client.domainBlockCopy(
              {
                dom,
                path,
                destxml: call.destxml,
                params: call.params,
                flags: call.flags,
              },
              options,
            );
            break;
        }
        return blockJobOf(
          await client.domainGetBlockJobInfo({ dom, path, flags: 0 }, options),
        );
      },
    );
  }

  async abortBlockJob(
    ref: MachineRef,
    target: string,
    pivot: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    assertDiskTarget(target);
    await this.run(
      ref,
      {
        procedure: 'domainBlockJobAbort',
        lane: 'long',
        signal,
        deadlineMs: blockJobEndDeadlineMs,
      },
      async (client, callSignal) => {
        const loaded = await this.load(client, ref, callSignal);
        diskOf(loaded, target);
        assertRunning(loaded);
        await client.domainBlockJobAbort(
          {
            dom: loaded.dom,
            path: target,
            flags: pivot ? DomainBlockJobAbortFlags.PIVOT : 0,
          },
          { signal: callSignal },
        );
      },
    );
  }

  async setBlockJobSpeed(
    ref: MachineRef,
    target: string,
    bandwidthMiBs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    assertDiskTarget(target);
    const bandwidth = bandwidthArg(bandwidthMiBs);
    await this.run(
      ref,
      { procedure: 'domainBlockJobSetSpeed', lane: 'change', signal },
      async (client, callSignal) => {
        const loaded = await this.load(client, ref, callSignal);
        diskOf(loaded, target);
        assertRunning(loaded);
        await client.domainBlockJobSetSpeed(
          { dom: loaded.dom, path: target, bandwidth, flags: 0 },
          { signal: callSignal },
        );
      },
    );
  }

  async jobStats(
    ref: MachineRef,
    options?: { completed?: boolean },
    signal?: AbortSignal,
  ): Promise<MachineJobStats> {
    return this.run(
      ref,
      { procedure: 'domainGetJobStats', lane: 'slow', signal },
      async (client, callSignal) => {
        const { type, params } = await client.domainGetJobStats(
          {
            dom: domainHandle(uuidBytes(ref.uuid)),
            flags: options?.completed ? DomainGetJobStatsFlags.COMPLETED : 0,
          },
          { signal: callSignal },
        );
        return jobStatsOf(type, params);
      },
    );
  }

  async abortJob(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    await this.run(
      ref,
      { procedure: 'domainAbortJob', lane: 'change', signal },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        await client.domainAbortJob({ dom }, { signal: callSignal });
      },
    );
  }

  async listCheckpoints(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineCheckpoint[]> {
    return this.run(
      ref,
      { procedure: 'domainListAllCheckpoints', lane: 'read', signal },
      async (client, callSignal) => {
        const { checkpoints } = await client.domainListAllCheckpoints(
          {
            dom: domainHandle(uuidBytes(ref.uuid)),
            needResults: 1,
            flags: 0,
          },
          { signal: callSignal },
        );
        const read = await pLimit(READ_CONCURRENCY).map(
          checkpoints,
          (checkpoint) => this.describe(client, checkpoint, callSignal),
        );
        return read.sort(byCheckpointAge);
      },
    );
  }

  async createCheckpoint(
    ref: MachineRef,
    request: CheckpointRequest,
    signal?: AbortSignal,
  ): Promise<MachineCheckpoint> {
    const xmlDesc = checkpointRequestXml(request);
    return this.run(
      ref,
      {
        procedure: 'domainCheckpointCreateXml',
        lane: 'change',
        signal,
        deadlineMs: slowDeadlineMs,
      },
      async (client, callSignal) => {
        const loaded = await this.load(client, ref, callSignal);
        assertDisksExist(loaded, request.disks);
        const { checkpoint } = await client.domainCheckpointCreateXml(
          {
            dom: loaded.dom,
            xmlDesc,
            flags: request.quiesce ? DomainCheckpointCreateFlags.QUIESCE : 0,
          },
          { signal: callSignal },
        );
        return this.describe(client, checkpoint, callSignal);
      },
      request.quiesce === true,
    );
  }

  async deleteCheckpoint(
    ref: MachineRef,
    name: string,
    options?: { children?: CheckpointDeleteScope },
    signal?: AbortSignal,
  ): Promise<void> {
    assertCheckpointReference(name);
    const flags = checkpointDeleteFlags(options?.children);
    await this.run(
      ref,
      {
        procedure: 'domainCheckpointDelete',
        lane: 'change',
        signal,
        deadlineMs: slowDeadlineMs,
      },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        const { checkpoint } = await client.domainCheckpointLookupByName(
          { dom, name, flags: 0 },
          { signal: callSignal },
        );
        await client.domainCheckpointDelete(
          { checkpoint, flags },
          { signal: callSignal },
        );
      },
    );
  }

  async beginBackup(
    ref: MachineRef,
    request: BackupRequest,
    signal?: AbortSignal,
  ): Promise<void> {
    const { backupXml, checkpointXml } = backupRequestXml(request);
    await this.run(
      ref,
      {
        procedure: 'domainBackupBegin',
        lane: 'change',
        signal,
        deadlineMs: slowDeadlineMs,
      },
      async (client, callSignal) => {
        const loaded = await this.load(client, ref, callSignal);
        assertDisksExist(loaded, request.disks);
        await client.domainBackupBegin(
          { dom: loaded.dom, backupXml, checkpointXml, flags: 0 },
          { signal: callSignal },
        );
      },
    );
  }

  async backup(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineBackup | null> {
    return this.run(
      ref,
      { procedure: 'domainBackupGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        if (dom.id < 0) return null;
        try {
          const { xml } = await client.domainBackupGetXmlDesc(
            { dom, flags: 0 },
            { signal: callSignal },
          );
          return parsed(() => backupOf(xml));
        } catch (error) {
          // No backup runs, or it ended between the two calls.
          if (
            error instanceof LibvirtError &&
            error.code === ErrorNumber.ERR_NO_DOMAIN_BACKUP
          )
            return null;
          throw error;
        }
      },
    );
  }

  async freezeFilesystems(
    ref: MachineRef,
    mountpoints?: string[],
    signal?: AbortSignal,
  ): Promise<number> {
    const list = mountpointsArg(mountpoints);
    return this.run(
      ref,
      {
        procedure: 'domainFsfreeze',
        lane: 'change',
        signal,
        deadlineMs: slowDeadlineMs,
      },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        const { filesystems } = await client.domainFsfreeze(
          { dom, mountpoints: list, flags: 0 },
          { signal: callSignal },
        );
        return filesystems;
      },
      true,
    );
  }

  async thawFilesystems(
    ref: MachineRef,
    mountpoints?: string[],
    signal?: AbortSignal,
  ): Promise<number> {
    const list = mountpointsArg(mountpoints);
    return this.run(
      ref,
      {
        procedure: 'domainFsthaw',
        lane: 'change',
        signal,
        deadlineMs: slowDeadlineMs,
      },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        const { filesystems } = await client.domainFsthaw(
          { dom, mountpoints: list, flags: 0 },
          { signal: callSignal },
        );
        return filesystems;
      },
      true,
    );
  }

  /** One host call whose libvirt errors are first `refined`; `agent` for calls through the guest agent. */
  private async run<T>(
    ref: MachineRef,
    options: Omit<HostCallOptions, 'subject'>,
    fn: HostCallFunction<T>,
    agent = false,
  ): Promise<T> {
    return this.host.call(
      { ...options, subject: subjectOf(ref.uuid) },
      async (client, signal, slow) => {
        try {
          return await fn(client, signal, slow);
        } catch (error) {
          throw refined(error, options.procedure, agent);
        }
      },
    );
  }

  private async domain(
    client: LibvirtClient,
    ref: MachineRef,
    signal: AbortSignal,
  ): Promise<NonnullDomain> {
    const { dom } = await client.domainLookupByUuid(
      { uuid: uuidBytes(ref.uuid) },
      { signal },
    );
    return dom;
  }

  private async load(
    client: LibvirtClient,
    ref: MachineRef,
    signal: AbortSignal,
    xmlOf: typeof domainXml = domainXml,
  ): Promise<Loaded> {
    const [dom, xml] = await together([
      this.domain(client, ref, signal),
      xmlOf(
        client,
        { dom: domainHandle(uuidBytes(ref.uuid)), flags: publicXml },
        signal,
      ),
    ]);
    return {
      dom,
      running: dom.id >= 0,
      disks: parsed(() => domainDisksOf(xml)),
    };
  }

  private async describe(
    client: LibvirtClient,
    checkpoint: NonnullDomainCheckpoint,
    signal: AbortSignal,
  ): Promise<MachineCheckpoint> {
    const { xml } = await client.domainCheckpointGetXmlDesc(
      { checkpoint, flags: DomainCheckpointXMLFlags.NO_DOMAIN },
      { signal },
    );
    return parsed(() => checkpointOf(xml));
  }
}
