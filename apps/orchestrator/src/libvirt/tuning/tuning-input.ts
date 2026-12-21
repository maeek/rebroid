import {
  DomainLifecycle,
  DomainLifecycleAction,
  DomainModificationImpact,
} from '@rebroid/libvirt-rpc';
import {
  MachineTuningInputError,
  type BandwidthLimits,
  type BlockIoLimit,
  type BlockIoTuneChange,
  type InterfaceBandwidthChange,
  type LifecycleAction,
  type LifecycleEvent,
  type MemoryLimitField,
  type MemoryLimits,
  type NumaTuningChange,
  type SchedulerField,
  type SchedulerParameters,
  type TuningScope,
} from '../contracts/libvirt-machine-tuning';
import {
  blockIoLimitFields,
  memoryLimitFields,
  schedulerFields,
} from './typed-params';

/** The largest unsigned 32-bit value: libvirt's `UINT` parameters and counts. */
export const UINT_MAX = 4_294_967_295;

/** The most virtual CPUs or I/O threads libvirt's protocol reports at once (`REMOTE_VCPUINFO_MAX`). */
export const MAX_VCPUS = 16_384;

/** I/O thread ids are positive unsigned 32-bit numbers. */
export const MAX_IOTHREAD_ID = UINT_MAX;

/** `virDomainModificationImpact` flags for a scope. */
export const scopeFlags = (scope: TuningScope): number => {
  if (scope === 'live') return DomainModificationImpact.LIVE;
  if (scope === 'config') return DomainModificationImpact.CONFIG;
  return DomainModificationImpact.LIVE | DomainModificationImpact.CONFIG;
};

/** Whether a scope changes the running machine. */
export const scopeIncludesLive = (scope: TuningScope): boolean =>
  scope === 'live' || scope === 'both';

/** A scope string from outside, checked. */
export const checkScope = (scope: unknown): TuningScope => {
  if (scope === 'live' || scope === 'config' || scope === 'both') return scope;
  throw new MachineTuningInputError(
    'value_out_of_range',
    'scope',
    'The scope must be live, config or both.',
  );
};

/** A whole number from `min` to `max`, or `MachineTuningInputError`. */
export const checkWhole = (
  value: unknown,
  field: string,
  min: number,
  max: number = Number.MAX_SAFE_INTEGER,
): number => {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new MachineTuningInputError(
      'value_out_of_range',
      field,
      `${field} must be a whole number from ${min} to ${max}.`,
    );
  }
  return value;
};

/**
 * A non-empty set of host CPU (or NUMA node) numbers below `count`, sorted and
 * without duplicates, or `MachineTuningInputError`.
 */
export const checkCpuSet = (
  cpus: readonly unknown[],
  count: number,
  field: string,
): number[] => {
  const outOfRange = new MachineTuningInputError(
    'cpus_out_of_range',
    field,
    `${field} must list at least one number from 0 to ${count - 1}.`,
  );
  if (!Array.isArray(cpus) || cpus.length === 0) throw outOfRange;
  const set = new Set<number>();
  for (const cpu of cpus) {
    if (
      typeof cpu !== 'number' ||
      !Number.isInteger(cpu) ||
      cpu < 0 ||
      cpu >= count
    ) {
      throw outOfRange;
    }
    set.add(cpu);
  }
  return [...set].sort((a, b) => a - b);
};

const emptyChange = (field: string): MachineTuningInputError =>
  new MachineTuningInputError(
    'empty_change',
    field,
    'The change has nothing to apply.',
  );

/** Scheduler values: shares and periods are non-negative, quotas may be -1 for no limit. */
export const checkSchedulerParameters = (
  parameters: SchedulerParameters,
): SchedulerParameters => {
  const checked: SchedulerParameters = {};
  for (const key of Object.keys(schedulerFields) as SchedulerField[]) {
    const value = parameters[key];
    if (value === undefined) continue;
    checked[key] = checkWhole(value, key, schedulerFields[key].signed ? -1 : 0);
  }
  if (Object.keys(checked).length === 0) throw emptyChange('parameters');
  return checked;
};

/** Memory limits in KiB, below libvirt's unlimited sentinel; null stays unlimited. */
export const checkMemoryLimits = (limits: MemoryLimits): MemoryLimits => {
  const checked: MemoryLimits = {};
  for (const key of Object.keys(memoryLimitFields) as MemoryLimitField[]) {
    const value = limits[key];
    if (value === undefined) continue;
    checked[key] =
      value === null
        ? null
        : checkWhole(value, key, 0, Number.MAX_SAFE_INTEGER - 1);
  }
  if (Object.keys(checked).length === 0) throw emptyChange('limits');
  return checked;
};

/** A NUMA change whose nodes are below the host's node count. */
export const checkNumaChange = (
  change: NumaTuningChange,
  nodeCount: number,
): NumaTuningChange => {
  const checked: NumaTuningChange = {};
  if (change.mode !== undefined) {
    if (
      !['strict', 'preferred', 'interleave', 'restrictive'].includes(
        change.mode,
      )
    ) {
      throw new MachineTuningInputError(
        'value_out_of_range',
        'mode',
        'The NUMA mode must be strict, preferred, interleave or restrictive.',
      );
    }
    checked.mode = change.mode;
  }
  if (change.nodeset !== undefined)
    checked.nodeset = checkCpuSet(change.nodeset, nodeCount, 'nodeset');
  if (checked.mode === undefined && checked.nodeset === undefined)
    throw emptyChange('numa');
  return checked;
};

const checkDirection = (
  limits: BandwidthLimits | null,
  field: 'inbound' | 'outbound',
): BandwidthLimits | null => {
  if (limits === null) return null;
  const checked: BandwidthLimits = {
    average: checkWhole(limits.average, `${field}.average`, 1, UINT_MAX),
    peak: checkWhole(limits.peak, `${field}.peak`, 0, UINT_MAX),
    burst: checkWhole(limits.burst, `${field}.burst`, 0, UINT_MAX),
  };
  if (limits.floor !== undefined) {
    if (field === 'outbound') {
      throw new MachineTuningInputError(
        'value_out_of_range',
        'outbound.floor',
        'Only inbound traffic has a floor.',
      );
    }
    checked.floor = checkWhole(limits.floor, 'inbound.floor', 0, UINT_MAX);
  }
  return checked;
};

/** Interface shaping: whole KiB/s and KiB values that fit libvirt's `UINT`. */
export const checkBandwidthChange = (
  change: InterfaceBandwidthChange,
): InterfaceBandwidthChange => {
  const checked: InterfaceBandwidthChange = {};
  if (change.inbound !== undefined)
    checked.inbound = checkDirection(change.inbound, 'inbound');
  if (change.outbound !== undefined)
    checked.outbound = checkDirection(change.outbound, 'outbound');
  if (checked.inbound === undefined && checked.outbound === undefined)
    throw emptyChange('bandwidth');
  return checked;
};

const groupNamePattern = /^[A-Za-z0-9_.-]{1,64}$/;

/** Block I/O limits: non-negative whole numbers, and a plain group name. */
export const checkBlockIoTuneChange = (
  change: BlockIoTuneChange,
): BlockIoTuneChange => {
  const limits: Partial<Record<BlockIoLimit, number>> = {};
  for (const key of Object.keys(blockIoLimitFields) as BlockIoLimit[]) {
    const value = change.limits?.[key];
    if (value !== undefined) limits[key] = checkWhole(value, key, 0);
  }
  const checked: BlockIoTuneChange = {};
  if (Object.keys(limits).length > 0) checked.limits = limits;
  if (change.groupName !== undefined) {
    if (!groupNamePattern.test(change.groupName)) {
      throw new MachineTuningInputError(
        'value_out_of_range',
        'groupName',
        'The group name may hold up to 64 letters, digits, dots, dashes and underscores.',
      );
    }
    checked.groupName = change.groupName;
  }
  if (checked.limits === undefined && checked.groupName === undefined)
    throw emptyChange('ioTune');
  return checked;
};

const lifecycleEvents: Readonly<Record<LifecycleEvent, number>> = {
  poweroff: DomainLifecycle.POWEROFF,
  reboot: DomainLifecycle.REBOOT,
  crash: DomainLifecycle.CRASH,
};

const lifecycleActions: Readonly<Record<LifecycleAction, number>> = {
  destroy: DomainLifecycleAction.DESTROY,
  restart: DomainLifecycleAction.RESTART,
  'rename-restart': DomainLifecycleAction.RESTART_RENAME,
  preserve: DomainLifecycleAction.PRESERVE,
  'coredump-destroy': DomainLifecycleAction.COREDUMP_DESTROY,
  'coredump-restart': DomainLifecycleAction.COREDUMP_RESTART,
};

/** The `virDomainLifecycle` and `virDomainLifecycleAction` codes; power off and reboot cannot dump core. */
export const lifecycleCodes = (
  event: LifecycleEvent,
  action: LifecycleAction,
): { type: number; action: number } => {
  const type = Object.hasOwn(lifecycleEvents, event)
    ? lifecycleEvents[event]
    : undefined;
  const code = Object.hasOwn(lifecycleActions, action)
    ? lifecycleActions[action]
    : undefined;
  if (type === undefined || code === undefined) {
    throw new MachineTuningInputError(
      'unsupported_action',
      'action',
      'This action is not one libvirt offers.',
    );
  }
  if (event !== 'crash' && action.startsWith('coredump-')) {
    throw new MachineTuningInputError(
      'unsupported_action',
      'action',
      'Only a crash can dump the guest core.',
    );
  }
  return { type, action: code };
};
