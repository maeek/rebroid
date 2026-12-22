import {
  DomainBlockCommitFlags,
  DomainBlockCopyFlags,
  DomainBlockJobType,
  DomainCheckpointDeleteFlags,
  DomainJobOperation,
  DomainJobType,
  TypedParameterType,
  type DomainGetBlockJobInfoRet,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  BlockJob,
  BlockJobKind,
  CheckpointDeleteScope,
  MachineJobOperation,
  MachineJobStats,
  MachineJobType,
} from '../contracts/libvirt-machine-storage';

const MIB = 1024 * 1024;

/** The highest speed limit accepted, in MiB/s: well past any disk, and safe as bytes in a 64-bit field. */
const MAX_BANDWIDTH_MIBS = 1024 * 1024;

/**
 * A speed limit in MiB/s as libvirt's `bandwidth` argument (MiB/s without a
 * `BYTES` flag); absent is 0, unthrottled. `Unsupported` for a value that is
 * not a whole number in range.
 */
export const bandwidthArg = (mibs: number | undefined): bigint => {
  const value = mibs ?? 0;
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_BANDWIDTH_MIBS) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The speed limit is not valid.',
    );
  }
  return BigInt(value);
};

/** A byte count libvirt takes as an unsigned 64-bit value; `minimum` is the smallest accepted. */
export const bytesArg = (bytes: number, minimum: number): bigint => {
  if (!Number.isSafeInteger(bytes) || bytes < minimum) {
    throw new LibvirtAdapterError('Unsupported', 'The size is not valid.');
  }
  return BigInt(bytes);
};

/**
 * `virDomainBlockCopy`'s typed parameters: the speed limit as `bandwidth`,
 * which this call takes in bytes per second. Empty when unthrottled.
 */
export const blockCopyParams = (mibs: number | undefined): TypedParam[] => {
  const bandwidth = bandwidthArg(mibs);
  if (bandwidth === 0n) return [];
  return [
    {
      field: 'bandwidth',
      value: {
        type: TypedParameterType.ULLONG,
        value: bandwidth * BigInt(MIB),
      },
    },
  ];
};

/** `virDomainBlockCopy` flags for a copy request. */
export const blockCopyFlags = (request: {
  shallow: boolean;
  reuseExternal: boolean;
}): number =>
  (request.shallow ? DomainBlockCopyFlags.SHALLOW : 0) |
  (request.reuseExternal ? DomainBlockCopyFlags.REUSE_EXT : 0);

/** `virDomainBlockCommit` flags: `ACTIVE` to commit the top image itself. */
export const blockCommitFlags = (active: boolean): number =>
  active ? DomainBlockCommitFlags.ACTIVE : 0;

/** A backing image of `target` in libvirt's `vda[3]` notation; null for none. */
export const chainImageArg = (
  target: string,
  index: number | undefined | null,
): string | null => {
  if (index === undefined || index === null) return null;
  if (!Number.isSafeInteger(index) || index < 1) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The backing image is not valid.',
    );
  }
  return `${target}[${index}]`;
};

export const checkpointDeleteFlags = (
  scope: CheckpointDeleteScope | undefined,
): number => {
  if (scope === 'children') return DomainCheckpointDeleteFlags.CHILDREN;
  if (scope === 'children-only')
    return DomainCheckpointDeleteFlags.CHILDREN_ONLY;
  return 0;
};

const blockJobKinds: ReadonlyMap<number, BlockJobKind> = new Map([
  [DomainBlockJobType.PULL, 'pull'],
  [DomainBlockJobType.COPY, 'copy'],
  [DomainBlockJobType.COMMIT, 'commit'],
  [DomainBlockJobType.ACTIVE_COMMIT, 'active-commit'],
  [DomainBlockJobType.BACKUP, 'backup'],
]);

/** Jobs that mirror writes and wait to be ended once they caught up. */
const mirroring: ReadonlySet<BlockJobKind> = new Set(['copy', 'active-commit']);

/**
 * `virDomainGetBlockJobInfo`'s answer, read without the `BYTES` flag so the
 * bandwidth is in MiB/s. Null when no job runs on the disk.
 */
export const blockJobOf = (info: DomainGetBlockJobInfoRet): BlockJob | null => {
  if (info.found === 0) return null;
  const kind = blockJobKinds.get(info.type) ?? 'unknown';
  const current = Number(info.cur);
  const end = Number(info.end);
  return {
    kind,
    current,
    end,
    bandwidthMiBs: Number(info.bandwidth),
    ready: mirroring.has(kind) && end > 0 && current === end,
  };
};

const jobTypes: ReadonlyMap<number, MachineJobType> = new Map([
  [DomainJobType.NONE, 'none'],
  [DomainJobType.BOUNDED, 'bounded'],
  [DomainJobType.UNBOUNDED, 'unbounded'],
  [DomainJobType.COMPLETED, 'completed'],
  [DomainJobType.FAILED, 'failed'],
  [DomainJobType.CANCELLED, 'cancelled'],
]);

const jobOperations: ReadonlyMap<number, MachineJobOperation> = new Map([
  [DomainJobOperation.START, 'start'],
  [DomainJobOperation.SAVE, 'save'],
  [DomainJobOperation.RESTORE, 'restore'],
  [DomainJobOperation.MIGRATION_IN, 'migration-in'],
  [DomainJobOperation.MIGRATION_OUT, 'migration-out'],
  [DomainJobOperation.SNAPSHOT, 'snapshot'],
  [DomainJobOperation.SNAPSHOT_REVERT, 'snapshot-revert'],
  [DomainJobOperation.DUMP, 'dump'],
  [DomainJobOperation.BACKUP, 'backup'],
  [DomainJobOperation.SNAPSHOT_DELETE, 'snapshot-delete'],
]);

/** Numeric typed parameters by field; strings and booleans are not needed here. */
const numbersOf = (params: readonly TypedParam[]): Map<string, number> => {
  const values = new Map<string, number>();
  for (const { field, value } of params) {
    if (value.type === TypedParameterType.STRING) continue;
    if (value.type === TypedParameterType.BOOLEAN) continue;
    const number = Number(value.value);
    if (Number.isFinite(number)) values.set(field, number);
  }
  return values;
};

/**
 * `virDomainGetJobStats`' answer. The fields are libvirt's
 * `VIR_DOMAIN_JOB_*` names; a field the job does not report is null. The
 * job's error message is not read: it is raw libvirt text.
 */
export const jobStatsOf = (
  type: number,
  params: readonly TypedParam[],
): MachineJobStats => {
  const values = numbersOf(params);
  const read = (field: string) => values.get(field) ?? null;
  const operation = read('operation');
  return {
    type: jobTypes.get(type) ?? 'none',
    operation:
      operation === null
        ? 'unknown'
        : (jobOperations.get(operation) ?? 'unknown'),
    timeElapsedMs: read('time_elapsed'),
    timeRemainingMs: read('time_remaining'),
    dataTotalBytes: read('data_total'),
    dataProcessedBytes: read('data_processed'),
    dataRemainingBytes: read('data_remaining'),
    memoryTotalBytes: read('memory_total'),
    memoryProcessedBytes: read('memory_processed'),
    memoryRemainingBytes: read('memory_remaining'),
    diskTotalBytes: read('disk_total'),
    diskProcessedBytes: read('disk_processed'),
    diskRemainingBytes: read('disk_remaining'),
  };
};
