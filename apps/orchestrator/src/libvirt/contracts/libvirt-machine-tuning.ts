import type { MachineRef } from './libvirt-host';

/**
 * Where a tuning change applies: `live` to the running machine only, `config`
 * to its stored definition only (the next start), `both` to each. A scope that
 * includes `live` needs a running (or paused) machine.
 */
export type TuningScope = 'live' | 'config' | 'both';

/**
 * One value as the running machine has it and as its stored definition has
 * it. `live` is null while the machine is not running, `config` for a
 * transient machine, and either is null when the host cannot report it.
 */
export interface TuningPair<T> {
  live: T | null;
  config: T | null;
}

/** The host's processors and memory that tuning values refer to. */
export interface HostTuningFacts {
  /** The number of host CPUs; CPU numbers run from 0 to `cpuCount - 1`. */
  cpuCount: number;
  /** The host CPUs that are online, ascending. */
  onlineCpus: number[];
  /** Free memory of each NUMA cell; empty when the host does not report NUMA. */
  numaCells: HostNumaCell[];
  /** Free huge pages of each size the host has; null when it reports none. */
  hugePages: HostHugePages[] | null;
}

/** One NUMA cell of the host. */
export interface HostNumaCell {
  /** The cell number. */
  cell: number;
  /** Free memory in the cell, in bytes. */
  freeBytes: number;
}

/** Free pages of one huge page size, summed over the host. */
export interface HostHugePages {
  /** The page size in KiB: 2048 or 1048576. */
  sizeKib: number;
  /** Free pages of this size. */
  freePages: number;
}

/** A machine's virtual CPU counts. */
export interface VcpuCounts {
  /** The virtual CPUs that are enabled. */
  current: number;
  /** The most virtual CPUs the machine can have without a restart. */
  maximum: number;
}

/** The host CPUs one virtual CPU may run on. */
export interface VcpuPin {
  /** The virtual CPU number, from 0. */
  vcpu: number;
  /** Host CPU numbers, ascending. */
  cpus: number[];
}

/** Where a virtual CPU of a running machine is now. */
export interface VcpuPlacement {
  /** The virtual CPU number, from 0. */
  vcpu: number;
  state: 'offline' | 'running' | 'blocked' | 'unknown';
  /** The host CPU it last ran on; null when libvirt does not say. */
  cpu: number | null;
  /** CPU time it has used, in nanoseconds. */
  cpuTimeNs: number;
}

/** One I/O thread of a machine and the host CPUs it may run on. */
export interface IothreadPin {
  /** The I/O thread id, from 1. */
  id: number;
  /** Host CPU numbers, ascending. */
  cpus: number[];
}

/**
 * The CPU scheduler values libvirt reports for QEMU machines, in libvirt's
 * units: `cpuShares` is a relative weight; periods are microseconds; quotas
 * are microseconds per period, where -1 (or 0 on newer hosts) means no limit.
 */
export type SchedulerField =
  | 'cpuShares'
  | 'vcpuPeriod'
  | 'vcpuQuota'
  | 'emulatorPeriod'
  | 'emulatorQuota'
  | 'globalPeriod'
  | 'globalQuota'
  | 'iothreadPeriod'
  | 'iothreadQuota';

/** Scheduler values by field; a field the host does not report is left out. */
export type SchedulerParameters = Partial<Record<SchedulerField, number>>;

/** A machine's CPU scheduler. */
export interface MachineScheduler {
  /** The scheduler's name, such as `posix`. */
  type: string;
  parameters: TuningPair<SchedulerParameters>;
}

/**
 * The memory limits of a machine's cgroup, in KiB: `hardLimitKib` is the most
 * the machine may use, `softLimitKib` what it is held to under memory
 * pressure, `swapHardLimitKib` memory plus swap, `minGuaranteeKib` what it is
 * guaranteed (not offered by QEMU).
 */
export type MemoryLimitField =
  'hardLimitKib' | 'softLimitKib' | 'swapHardLimitKib' | 'minGuaranteeKib';

/**
 * Memory limits by field. A field the host does not report is left out; null
 * means unlimited.
 */
export type MemoryLimits = Partial<Record<MemoryLimitField, number | null>>;

/** The NUMA memory policy libvirt applies to a machine's memory. */
export type NumaMode = 'strict' | 'preferred' | 'interleave' | 'restrictive';

/** A machine's NUMA memory placement. */
export interface NumaTuning {
  /** The policy; null when the host does not report one. */
  mode: NumaMode | null;
  /** The host NUMA nodes the memory may come from, ascending; null when not set. */
  nodeset: number[] | null;
}

/** The NUMA values to change; a value left out stays as it is. */
export interface NumaTuningChange {
  mode?: NumaMode;
  /** Host NUMA nodes; must not be empty. */
  nodeset?: number[];
}

/** One direction's limits of an interface: rates in KiB/s, burst in KiB. */
export interface BandwidthLimits {
  /** The long-term average rate; never 0 here, because 0 means no limit. */
  average: number;
  /** The highest rate while bursting; 0 when not set. */
  peak: number;
  /** How much may be sent at peak rate; 0 when not set. */
  burst: number;
  /** Inbound only: the rate guaranteed on a libvirt network with a QoS root; 0 when not set. */
  floor?: number;
}

/** An interface's traffic shaping; a null direction is not limited. */
export interface InterfaceBandwidth {
  inbound: BandwidthLimits | null;
  outbound: BandwidthLimits | null;
}

/**
 * A change of an interface's shaping. A direction left out stays as it is;
 * null removes its limit. `floor` is sent only when given.
 */
export interface InterfaceBandwidthChange {
  inbound?: BandwidthLimits | null;
  outbound?: BandwidthLimits | null;
}

/** The shaping of one network interface of the machine. */
export interface InterfaceTuning {
  /** The interface's MAC address, lower case; the id writes use. */
  mac: string;
  /** The host device of the running interface, such as `vnet3`; null while off. */
  target: string | null;
  bandwidth: TuningPair<InterfaceBandwidth>;
}

/**
 * libvirt's block I/O limits, as `virDomainSetBlockIoTune` names them in
 * camel case: `*BytesSec` in bytes per second, `*IopsSec` in operations per
 * second, `*Max` the burst ceiling, `*MaxLength` how many seconds a burst may
 * last, `sizeIopsSec` the request size one operation counts for. 0 means no
 * limit.
 */
export type BlockIoLimit =
  | 'totalBytesSec'
  | 'readBytesSec'
  | 'writeBytesSec'
  | 'totalIopsSec'
  | 'readIopsSec'
  | 'writeIopsSec'
  | 'totalBytesSecMax'
  | 'readBytesSecMax'
  | 'writeBytesSecMax'
  | 'totalIopsSecMax'
  | 'readIopsSecMax'
  | 'writeIopsSecMax'
  | 'totalBytesSecMaxLength'
  | 'readBytesSecMaxLength'
  | 'writeBytesSecMaxLength'
  | 'totalIopsSecMaxLength'
  | 'readIopsSecMaxLength'
  | 'writeIopsSecMaxLength'
  | 'sizeIopsSec';

/** A disk's I/O throttling. */
export interface BlockIoTune {
  /** Limits by name; a limit the host does not report is left out. */
  limits: Partial<Record<BlockIoLimit, number>>;
  /** The throttle group the disk shares its limits with; null when none. */
  groupName: string | null;
}

/** A change of a disk's throttling; a value left out stays as it is. */
export interface BlockIoTuneChange {
  limits?: Partial<Record<BlockIoLimit, number>>;
  /** A throttle group name; disks in one group share the limits. */
  groupName?: string;
}

/** The throttling of one disk of the machine. */
export interface DiskTuning {
  /** The disk's target, such as `vda`; the id writes use. */
  target: string;
  /** The disk's device kind, such as `disk` or `cdrom`. */
  device: string;
  ioTune: TuningPair<BlockIoTune>;
}

/** The guest events whose handling `setLifecycleAction` changes. */
export type LifecycleEvent = 'poweroff' | 'reboot' | 'crash';

/**
 * What libvirt does on a guest event. Power off and reboot take only
 * `destroy`, `restart`, `rename-restart` and `preserve`.
 */
export type LifecycleAction =
  | 'destroy'
  | 'restart'
  | 'rename-restart'
  | 'preserve'
  | 'coredump-destroy'
  | 'coredump-restart';

/** What libvirt does when a disk lock is lost. */
export type LockFailureAction = 'poweroff' | 'restart' | 'pause' | 'ignore';

/** A machine's guest event handling; null when the definition does not say. */
export interface LifecycleActions {
  onPoweroff: LifecycleAction | null;
  onReboot: LifecycleAction | null;
  onCrash: LifecycleAction | null;
  /** Read only: libvirt offers no live call to change it. */
  onLockfailure: LockFailureAction | null;
}

/** The guest memory as the balloon sets it, in KiB. */
export interface BalloonMemory {
  /** The memory the guest has now. */
  currentKib: number;
  /** The memory the guest can grow to. */
  maximumKib: number;
}

/**
 * Everything that can be tuned on a machine, read at once. Each section the
 * host cannot report is null (or null on one side of its pair) rather than
 * failing the read.
 */
export interface MachineTuning {
  /** Whether the machine is running or paused, so `live` values apply. */
  running: boolean;
  /** Whether the machine has a stored definition, so `config` values apply. */
  persistent: boolean;
  host: HostTuningFacts;
  vcpus: TuningPair<VcpuCounts>;
  vcpuPins: TuningPair<VcpuPin[]>;
  /** Running machines only. */
  vcpuPlacement: VcpuPlacement[] | null;
  /** The host CPUs QEMU's own threads may run on; empty when the host reports no emulator threads. */
  emulatorPin: TuningPair<number[]>;
  iothreads: TuningPair<IothreadPin[]>;
  scheduler: MachineScheduler | null;
  memoryLimits: TuningPair<MemoryLimits>;
  /** From the machine's XML. */
  balloon: TuningPair<BalloonMemory>;
  /** How often the balloon driver collects guest memory statistics, in seconds; 0 when it does not. */
  memoryStatsPeriod: TuningPair<number>;
  numa: TuningPair<NumaTuning>;
  interfaces: InterfaceTuning[];
  disks: DiskTuning[];
  /** From the machine's XML. */
  lifecycle: TuningPair<LifecycleActions>;
}

/** Why a tuning input was refused before it reached libvirt. */
export type MachineTuningInputCode =
  /** A host CPU or NUMA node number outside the host's range, or an empty set. */
  | 'cpus_out_of_range'
  /** A count, id or limit that is not a whole number in its range. */
  | 'value_out_of_range'
  /** No device of the machine has this target or MAC address. */
  | 'unknown_device'
  /** The change has nothing to apply. */
  | 'empty_change'
  /** The action does not apply to this event. */
  | 'unsupported_action';

/**
 * A tuning input that is not valid for the machine or host, refused before any
 * change is made. The message is safe to show; `field` names the input.
 */
export class MachineTuningInputError extends Error {
  override name = 'MachineTuningInputError';

  constructor(
    readonly code: MachineTuningInputCode,
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

export const LIBVIRT_MACHINE_TUNING = Symbol('LIBVIRT_MACHINE_TUNING');

/**
 * Live and stored tuning of a machine: CPU counts and pinning, I/O threads,
 * scheduler, memory limits, NUMA placement, interface shaping, disk
 * throttling and guest event handling. Every write takes a `TuningScope`; a
 * scope with `live` on a machine that is not running is `InvalidState`.
 * Inputs the adapter can check (CPU numbers against the host, ids, ranges)
 * throw `MachineTuningInputError`; whatever libvirt refuses throws
 * `LibvirtAdapterError`.
 */
export interface LibvirtMachineTuningPort {
  readTuning(ref: MachineRef, signal?: AbortSignal): Promise<MachineTuning>;
  /** Enables `count` virtual CPUs, up to the machine's maximum. */
  setVcpus(
    ref: MachineRef,
    count: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  pinVcpu(
    ref: MachineRef,
    vcpu: number,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  pinEmulator(
    ref: MachineRef,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  pinIothread(
    ref: MachineRef,
    id: number,
    cpus: readonly number[],
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  addIothread(
    ref: MachineRef,
    id: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** libvirt refuses to remove an I/O thread a disk still uses. */
  removeIothread(
    ref: MachineRef,
    id: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Sets the balloon target: the memory the guest has, up to its maximum. */
  setMemory(
    ref: MachineRef,
    kib: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** 0 stops the statistics collection. */
  setMemoryStatsPeriod(
    ref: MachineRef,
    seconds: number,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  setSchedulerParameters(
    ref: MachineRef,
    parameters: SchedulerParameters,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** A null limit becomes unlimited. */
  setMemoryLimits(
    ref: MachineRef,
    limits: MemoryLimits,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  setNumaTuning(
    ref: MachineRef,
    change: NumaTuningChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** `device` is the interface's MAC address or its running target. */
  setInterfaceBandwidth(
    ref: MachineRef,
    device: string,
    change: InterfaceBandwidthChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  /** `disk` is the disk's target, such as `vda`. */
  setBlockIoTune(
    ref: MachineRef,
    disk: string,
    change: BlockIoTuneChange,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
  setLifecycleAction(
    ref: MachineRef,
    event: LifecycleEvent,
    action: LifecycleAction,
    scope: TuningScope,
    signal?: AbortSignal,
  ): Promise<void>;
}
