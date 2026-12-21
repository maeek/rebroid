import { DomainNumatuneMemMode, type TypedParam } from '@rebroid/libvirt-rpc';
import type {
  BandwidthLimits,
  BlockIoLimit,
  BlockIoTune,
  BlockIoTuneChange,
  InterfaceBandwidth,
  InterfaceBandwidthChange,
  MemoryLimitField,
  MemoryLimits,
  NumaMode,
  NumaTuning,
  NumaTuningChange,
  SchedulerField,
  SchedulerParameters,
} from '../contracts/libvirt-machine-tuning';
import { formatCpuset, parseCpuset } from './cpumap';

/** `virTypedParameterType` codes, as `remote_typed_param_value` tags them. */
const PARAM_INT = 1;
const PARAM_UINT = 2;
const PARAM_LLONG = 3;
const PARAM_ULLONG = 4;
const PARAM_STRING = 7;

/** `VIR_DOMAIN_MEMORY_PARAM_UNLIMITED`: libvirt's "no limit" for memory parameters, in KiB. */
export const MEMORY_PARAM_UNLIMITED = 9_007_199_254_740_991n;

type Values = ReadonlyMap<string, number | string>;

/** Typed parameters by field, with 64-bit numbers as numbers and booleans as 0 or 1. */
export const paramValues = (params: readonly TypedParam[]): Values => {
  const values = new Map<string, number | string>();
  for (const { field, value } of params) {
    if (value.type === PARAM_STRING) values.set(field, value.value);
    else if (value.type === PARAM_LLONG || value.type === PARAM_ULLONG)
      values.set(field, Number(value.value));
    else values.set(field, value.value);
  }
  return values;
};

const numberOf = (values: Values, field: string): number | null => {
  const value = values.get(field);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const textOf = (values: Values, field: string): string | null => {
  const value = values.get(field);
  return typeof value === 'string' ? value : null;
};

export const intParam = (field: string, value: number): TypedParam => ({
  field,
  value: { type: PARAM_INT, value },
});

export const uintParam = (field: string, value: number): TypedParam => ({
  field,
  value: { type: PARAM_UINT, value },
});

export const llongParam = (field: string, value: number): TypedParam => ({
  field,
  value: { type: PARAM_LLONG, value: BigInt(value) },
});

export const ullongParam = (
  field: string,
  value: number | bigint,
): TypedParam => ({
  field,
  value: { type: PARAM_ULLONG, value: BigInt(value) },
});

export const stringParam = (field: string, value: string): TypedParam => ({
  field,
  value: { type: PARAM_STRING, value },
});

/** Each scheduler field's libvirt name and whether it is a signed quota (`LLONG`) or not (`ULLONG`). */
export const schedulerFields: Readonly<
  Record<SchedulerField, { name: string; signed: boolean }>
> = {
  cpuShares: { name: 'cpu_shares', signed: false },
  vcpuPeriod: { name: 'vcpu_period', signed: false },
  vcpuQuota: { name: 'vcpu_quota', signed: true },
  emulatorPeriod: { name: 'emulator_period', signed: false },
  emulatorQuota: { name: 'emulator_quota', signed: true },
  globalPeriod: { name: 'global_period', signed: false },
  globalQuota: { name: 'global_quota', signed: true },
  iothreadPeriod: { name: 'iothread_period', signed: false },
  iothreadQuota: { name: 'iothread_quota', signed: true },
};

const schedulerEntries = Object.entries(schedulerFields) as [
  SchedulerField,
  { name: string; signed: boolean },
][];

/** The known scheduler fields of `virDomainGetSchedulerParametersFlags`. */
export const schedulerParametersOf = (
  params: readonly TypedParam[],
): SchedulerParameters => {
  const values = paramValues(params);
  const read: SchedulerParameters = {};
  for (const [key, { name }] of schedulerEntries) {
    const value = numberOf(values, name);
    if (value !== null) read[key] = value;
  }
  return read;
};

/** Scheduler values as `virDomainSetSchedulerParametersFlags` takes them. */
export const schedulerParams = (
  parameters: SchedulerParameters,
): TypedParam[] => {
  const params: TypedParam[] = [];
  for (const [key, { name, signed }] of schedulerEntries) {
    const value = parameters[key];
    if (value === undefined) continue;
    params.push(signed ? llongParam(name, value) : ullongParam(name, value));
  }
  return params;
};

export const memoryLimitFields: Readonly<Record<MemoryLimitField, string>> = {
  hardLimitKib: 'hard_limit',
  softLimitKib: 'soft_limit',
  swapHardLimitKib: 'swap_hard_limit',
  minGuaranteeKib: 'min_guarantee',
};

const memoryEntries = Object.entries(memoryLimitFields) as [
  MemoryLimitField,
  string,
][];

const unlimited = Number(MEMORY_PARAM_UNLIMITED);

/** The memory limits of `virDomainGetMemoryParameters`; the unlimited sentinel becomes null. */
export const memoryLimitsOf = (params: readonly TypedParam[]): MemoryLimits => {
  const values = paramValues(params);
  const read: MemoryLimits = {};
  for (const [key, name] of memoryEntries) {
    const value = numberOf(values, name);
    if (value === null) continue;
    read[key] = value >= unlimited ? null : value;
  }
  return read;
};

/** Memory limits as `virDomainSetMemoryParameters` takes them; null becomes unlimited. */
export const memoryLimitParams = (limits: MemoryLimits): TypedParam[] => {
  const params: TypedParam[] = [];
  for (const [key, name] of memoryEntries) {
    const value = limits[key];
    if (value === undefined) continue;
    params.push(
      ullongParam(name, value === null ? MEMORY_PARAM_UNLIMITED : value),
    );
  }
  return params;
};

const numaModes: readonly [NumaMode, number][] = [
  ['strict', DomainNumatuneMemMode.STRICT],
  ['preferred', DomainNumatuneMemMode.PREFERRED],
  ['interleave', DomainNumatuneMemMode.INTERLEAVE],
  ['restrictive', DomainNumatuneMemMode.RESTRICTIVE],
];

/** The NUMA placement of `virDomainGetNumaParameters`. */
export const numaTuningOf = (params: readonly TypedParam[]): NumaTuning => {
  const values = paramValues(params);
  const code = numberOf(values, 'numa_mode');
  const nodeset = textOf(values, 'numa_nodeset');
  return {
    mode: numaModes.find(([, value]) => value === code)?.[0] ?? null,
    nodeset: nodeset ? parseCpuset(nodeset) : null,
  };
};

/** A NUMA change as `virDomainSetNumaParameters` takes it. */
export const numaParams = (change: NumaTuningChange): TypedParam[] => {
  const params: TypedParam[] = [];
  if (change.mode !== undefined) {
    const mode = change.mode;
    const code = numaModes.find(([name]) => name === mode)?.[1];
    if (code !== undefined) params.push(intParam('numa_mode', code));
  }
  if (change.nodeset !== undefined)
    params.push(stringParam('numa_nodeset', formatCpuset(change.nodeset)));
  return params;
};

const directionOf = (
  values: Values,
  prefix: 'inbound' | 'outbound',
): BandwidthLimits | null => {
  const average = numberOf(values, `${prefix}.average`) ?? 0;
  if (average === 0) return null;
  const limits: BandwidthLimits = {
    average,
    peak: numberOf(values, `${prefix}.peak`) ?? 0,
    burst: numberOf(values, `${prefix}.burst`) ?? 0,
  };
  if (prefix === 'inbound')
    limits.floor = numberOf(values, 'inbound.floor') ?? 0;
  return limits;
};

/** The shaping of `virDomainGetInterfaceParameters`. */
export const interfaceBandwidthOf = (
  params: readonly TypedParam[],
): InterfaceBandwidth => {
  const values = paramValues(params);
  return {
    inbound: directionOf(values, 'inbound'),
    outbound: directionOf(values, 'outbound'),
  };
};

const directionParams = (
  prefix: 'inbound' | 'outbound',
  limits: BandwidthLimits | null,
): TypedParam[] => {
  // An average of 0 removes the direction's limits.
  if (limits === null) return [uintParam(`${prefix}.average`, 0)];
  const params = [
    uintParam(`${prefix}.average`, limits.average),
    uintParam(`${prefix}.peak`, limits.peak),
    uintParam(`${prefix}.burst`, limits.burst),
  ];
  if (prefix === 'inbound' && limits.floor !== undefined)
    params.push(uintParam('inbound.floor', limits.floor));
  return params;
};

/** A shaping change as `virDomainSetInterfaceParameters` takes it. */
export const interfaceBandwidthParams = (
  change: InterfaceBandwidthChange,
): TypedParam[] => [
  ...(change.inbound === undefined
    ? []
    : directionParams('inbound', change.inbound)),
  ...(change.outbound === undefined
    ? []
    : directionParams('outbound', change.outbound)),
];

/** Each block I/O limit's libvirt name. */
export const blockIoLimitFields: Readonly<Record<BlockIoLimit, string>> = {
  totalBytesSec: 'total_bytes_sec',
  readBytesSec: 'read_bytes_sec',
  writeBytesSec: 'write_bytes_sec',
  totalIopsSec: 'total_iops_sec',
  readIopsSec: 'read_iops_sec',
  writeIopsSec: 'write_iops_sec',
  totalBytesSecMax: 'total_bytes_sec_max',
  readBytesSecMax: 'read_bytes_sec_max',
  writeBytesSecMax: 'write_bytes_sec_max',
  totalIopsSecMax: 'total_iops_sec_max',
  readIopsSecMax: 'read_iops_sec_max',
  writeIopsSecMax: 'write_iops_sec_max',
  totalBytesSecMaxLength: 'total_bytes_sec_max_length',
  readBytesSecMaxLength: 'read_bytes_sec_max_length',
  writeBytesSecMaxLength: 'write_bytes_sec_max_length',
  totalIopsSecMaxLength: 'total_iops_sec_max_length',
  readIopsSecMaxLength: 'read_iops_sec_max_length',
  writeIopsSecMaxLength: 'write_iops_sec_max_length',
  sizeIopsSec: 'size_iops_sec',
};

const blockIoEntries = Object.entries(blockIoLimitFields) as [
  BlockIoLimit,
  string,
][];

/** The throttling of `virDomainGetBlockIoTune`. */
export const blockIoTuneOf = (params: readonly TypedParam[]): BlockIoTune => {
  const values = paramValues(params);
  const limits: BlockIoTune['limits'] = {};
  for (const [key, name] of blockIoEntries) {
    const value = numberOf(values, name);
    if (value !== null) limits[key] = value;
  }
  const groupName = textOf(values, 'group_name');
  return { limits, groupName: groupName ? groupName : null };
};

/** A throttling change as `virDomainSetBlockIoTune` takes it. */
export const blockIoTuneParams = (change: BlockIoTuneChange): TypedParam[] => {
  const params: TypedParam[] = [];
  for (const [key, name] of blockIoEntries) {
    const value = change.limits?.[key];
    if (value !== undefined) params.push(ullongParam(name, value));
  }
  if (change.groupName !== undefined)
    params.push(stringParam('group_name', change.groupName));
  return params;
};
