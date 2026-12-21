import {
  ApiProperty,
  ApiPropertyOptional,
  type ApiPropertyOptions,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type {
  BandwidthLimits,
  BlockIoLimit,
  LifecycleAction,
  MachineTuning,
  MemoryLimitField,
  NumaMode,
  SchedulerField,
  TuningScope,
} from '../../libvirt/contracts/libvirt-machine-tuning';
import type {
  MachineTuningChange,
  MachineTuningResult,
} from '../tuning/machine-tuning.service';

const tuningScopes: readonly TuningScope[] = ['live', 'config', 'both'];
const numaModes: readonly NumaMode[] = [
  'strict',
  'preferred',
  'interleave',
  'restrictive',
];
const lifecycleActions: readonly LifecycleAction[] = [
  'destroy',
  'restart',
  'rename-restart',
  'preserve',
  'coredump-destroy',
  'coredump-restart',
];
const schedulerFields: readonly SchedulerField[] = [
  'cpuShares',
  'vcpuPeriod',
  'vcpuQuota',
  'emulatorPeriod',
  'emulatorQuota',
  'globalPeriod',
  'globalQuota',
  'iothreadPeriod',
  'iothreadQuota',
];
const memoryLimitFields: readonly MemoryLimitField[] = [
  'hardLimitKib',
  'softLimitKib',
  'swapHardLimitKib',
  'minGuaranteeKib',
];
const blockIoLimits: readonly BlockIoLimit[] = [
  'totalBytesSec',
  'readBytesSec',
  'writeBytesSec',
  'totalIopsSec',
  'readIopsSec',
  'writeIopsSec',
  'totalBytesSecMax',
  'readBytesSecMax',
  'writeBytesSecMax',
  'totalIopsSecMax',
  'readIopsSecMax',
  'writeIopsSecMax',
  'totalBytesSecMaxLength',
  'readBytesSecMaxLength',
  'writeBytesSecMaxLength',
  'totalIopsSecMaxLength',
  'readIopsSecMaxLength',
  'writeIopsSecMaxLength',
  'sizeIopsSec',
];
const MAX_CPUS = 4096;
const MAX_ITEMS = 512;

/** An object of whole numbers by name, as the OpenAPI document describes it. */
const numberMap = (
  keys: readonly string[],
  options: {
    nullableValues?: boolean;
    nullable?: boolean;
    description?: string;
  } = {},
): ApiPropertyOptions =>
  ({
    type: 'object',
    properties: Object.fromEntries(
      keys.map((key) => [
        key,
        {
          type: 'integer',
          ...(options.nullableValues ? { nullable: true } : {}),
        },
      ]),
    ),
    ...(options.nullable ? { nullable: true } : {}),
    ...(options.description ? { description: options.description } : {}),
  }) as ApiPropertyOptions;

/** Picks the known keys with whole-number values, so nothing else reaches libvirt. */
const pickNumbers = <K extends string>(
  value: unknown,
  keys: readonly K[],
  nullable: boolean,
): Partial<Record<K, number | null>> | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const source = value as Record<string, unknown>;
  const result: Partial<Record<K, number | null>> = {};
  for (const key of keys) {
    const entry = source[key];
    if (entry === null && nullable) result[key] = null;
    else if (typeof entry === 'number' && Number.isInteger(entry))
      result[key] = entry;
  }
  return result;
};

// ---------- reads ----------

class HostNumaCellDto {
  @ApiProperty() cell!: number;
  @ApiProperty() freeBytes!: number;
}

class HostHugePagesDto {
  @ApiProperty() sizeKib!: number;
  @ApiProperty() freePages!: number;
}

class HostTuningFactsDto {
  @ApiProperty() cpuCount!: number;
  @ApiProperty({ type: [Number] }) onlineCpus!: number[];
  @ApiProperty({ type: [HostNumaCellDto] }) numaCells!: HostNumaCellDto[];
  @ApiProperty({ type: [HostHugePagesDto], nullable: true })
  hugePages!: HostHugePagesDto[] | null;
}

class VcpuCountsDto {
  @ApiProperty() current!: number;
  @ApiProperty() maximum!: number;
}

class VcpuCountsPairDto {
  @ApiProperty({ type: VcpuCountsDto, nullable: true })
  live!: VcpuCountsDto | null;
  @ApiProperty({ type: VcpuCountsDto, nullable: true })
  config!: VcpuCountsDto | null;
}

export class VcpuPinDto {
  @ApiProperty() @IsInt() @Min(0) vcpu!: number;

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(MAX_CPUS)
  @IsInt({ each: true })
  @Min(0, { each: true })
  cpus!: number[];
}

class VcpuPinsPairDto {
  @ApiProperty({ type: [VcpuPinDto], nullable: true }) live!:
    VcpuPinDto[] | null;
  @ApiProperty({ type: [VcpuPinDto], nullable: true }) config!:
    VcpuPinDto[] | null;
}

class VcpuPlacementDto {
  @ApiProperty() vcpu!: number;
  @ApiProperty({ enum: ['offline', 'running', 'blocked', 'unknown'] })
  state!: 'offline' | 'running' | 'blocked' | 'unknown';
  @ApiProperty({ type: Number, nullable: true }) cpu!: number | null;
  @ApiProperty() cpuTimeNs!: number;
}

class CpuSetPairDto {
  @ApiProperty({ type: [Number], nullable: true }) live!: number[] | null;
  @ApiProperty({ type: [Number], nullable: true }) config!: number[] | null;
}

export class IothreadPinDto {
  @ApiProperty() @IsInt() @Min(1) id!: number;

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(MAX_CPUS)
  @IsInt({ each: true })
  @Min(0, { each: true })
  cpus!: number[];
}

class IothreadPinsPairDto {
  @ApiProperty({ type: [IothreadPinDto], nullable: true }) live!:
    IothreadPinDto[] | null;
  @ApiProperty({ type: [IothreadPinDto], nullable: true }) config!:
    IothreadPinDto[] | null;
}

class SchedulerPairDto {
  @ApiProperty(numberMap(schedulerFields, { nullable: true }))
  live!: Partial<Record<SchedulerField, number>> | null;
  @ApiProperty(numberMap(schedulerFields, { nullable: true }))
  config!: Partial<Record<SchedulerField, number>> | null;
}

class MachineSchedulerDto {
  @ApiProperty() type!: string;
  @ApiProperty({ type: SchedulerPairDto }) parameters!: SchedulerPairDto;
}

class MemoryLimitsPairDto {
  @ApiProperty(
    numberMap(memoryLimitFields, { nullableValues: true, nullable: true }),
  )
  live!: Partial<Record<MemoryLimitField, number | null>> | null;
  @ApiProperty(
    numberMap(memoryLimitFields, { nullableValues: true, nullable: true }),
  )
  config!: Partial<Record<MemoryLimitField, number | null>> | null;
}

class BalloonMemoryDto {
  @ApiProperty() currentKib!: number;
  @ApiProperty() maximumKib!: number;
}

class BalloonPairDto {
  @ApiProperty({ type: BalloonMemoryDto, nullable: true })
  live!: BalloonMemoryDto | null;
  @ApiProperty({ type: BalloonMemoryDto, nullable: true })
  config!: BalloonMemoryDto | null;
}

class NumberPairDto {
  @ApiProperty({ type: Number, nullable: true }) live!: number | null;
  @ApiProperty({ type: Number, nullable: true }) config!: number | null;
}

class NumaTuningDto {
  @ApiProperty({ enum: numaModes, nullable: true }) mode!: NumaMode | null;
  @ApiProperty({ type: [Number], nullable: true }) nodeset!: number[] | null;
}

class NumaPairDto {
  @ApiProperty({ type: NumaTuningDto, nullable: true })
  live!: NumaTuningDto | null;
  @ApiProperty({ type: NumaTuningDto, nullable: true })
  config!: NumaTuningDto | null;
}

export class BandwidthLimitsDto {
  @ApiProperty({ description: 'Average rate in KiB/s; at least 1.' })
  @IsInt()
  @Min(1)
  average!: number;

  @ApiProperty({ description: 'Peak rate in KiB/s; 0 when not set.' })
  @IsInt()
  @Min(0)
  peak!: number;

  @ApiProperty({ description: 'Burst size in KiB; 0 when not set.' })
  @IsInt()
  @Min(0)
  burst!: number;

  @ApiPropertyOptional({
    description: 'Inbound only: the guaranteed rate in KiB/s.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  floor?: number;
}

class InterfaceBandwidthDto {
  @ApiProperty({ type: BandwidthLimitsDto, nullable: true })
  inbound!: BandwidthLimitsDto | null;
  @ApiProperty({ type: BandwidthLimitsDto, nullable: true })
  outbound!: BandwidthLimitsDto | null;
}

class InterfaceBandwidthPairDto {
  @ApiProperty({ type: InterfaceBandwidthDto, nullable: true })
  live!: InterfaceBandwidthDto | null;
  @ApiProperty({ type: InterfaceBandwidthDto, nullable: true })
  config!: InterfaceBandwidthDto | null;
}

class InterfaceTuningDto {
  @ApiProperty() mac!: string;
  @ApiProperty({ type: String, nullable: true }) target!: string | null;
  @ApiProperty({ type: InterfaceBandwidthPairDto })
  bandwidth!: InterfaceBandwidthPairDto;
}

class BlockIoTuneDto {
  @ApiProperty(numberMap(blockIoLimits))
  limits!: Partial<Record<BlockIoLimit, number>>;
  @ApiProperty({ type: String, nullable: true }) groupName!: string | null;
}

class BlockIoTunePairDto {
  @ApiProperty({ type: BlockIoTuneDto, nullable: true })
  live!: BlockIoTuneDto | null;
  @ApiProperty({ type: BlockIoTuneDto, nullable: true })
  config!: BlockIoTuneDto | null;
}

class DiskTuningDto {
  @ApiProperty() target!: string;
  @ApiProperty() device!: string;
  @ApiProperty({ type: BlockIoTunePairDto }) ioTune!: BlockIoTunePairDto;
}

class LifecycleActionsDto {
  @ApiProperty({ enum: lifecycleActions, nullable: true })
  onPoweroff!: LifecycleAction | null;
  @ApiProperty({ enum: lifecycleActions, nullable: true })
  onReboot!: LifecycleAction | null;
  @ApiProperty({ enum: lifecycleActions, nullable: true })
  onCrash!: LifecycleAction | null;
  @ApiProperty({
    enum: ['poweroff', 'restart', 'pause', 'ignore'],
    nullable: true,
  })
  onLockfailure!: 'poweroff' | 'restart' | 'pause' | 'ignore' | null;
}

class LifecyclePairDto {
  @ApiProperty({ type: LifecycleActionsDto, nullable: true })
  live!: LifecycleActionsDto | null;
  @ApiProperty({ type: LifecycleActionsDto, nullable: true })
  config!: LifecycleActionsDto | null;
}

/** Everything that can be tuned on a machine: `live` as it runs, `config` as it starts next time. */
export class MachineTuningDto {
  @ApiProperty() running!: boolean;
  @ApiProperty() persistent!: boolean;
  @ApiProperty({ type: HostTuningFactsDto }) host!: HostTuningFactsDto;
  @ApiProperty({ type: VcpuCountsPairDto }) vcpus!: VcpuCountsPairDto;
  @ApiProperty({ type: VcpuPinsPairDto }) vcpuPins!: VcpuPinsPairDto;
  @ApiProperty({ type: [VcpuPlacementDto], nullable: true })
  vcpuPlacement!: VcpuPlacementDto[] | null;
  @ApiProperty({ type: CpuSetPairDto }) emulatorPin!: CpuSetPairDto;
  @ApiProperty({ type: IothreadPinsPairDto }) iothreads!: IothreadPinsPairDto;
  @ApiProperty({ type: MachineSchedulerDto, nullable: true })
  scheduler!: MachineSchedulerDto | null;
  @ApiProperty({ type: MemoryLimitsPairDto })
  memoryLimits!: MemoryLimitsPairDto;
  @ApiProperty({ type: BalloonPairDto }) balloon!: BalloonPairDto;
  @ApiProperty({ type: NumberPairDto }) memoryStatsPeriod!: NumberPairDto;
  @ApiProperty({ type: NumaPairDto }) numa!: NumaPairDto;
  @ApiProperty({ type: [InterfaceTuningDto] })
  interfaces!: InterfaceTuningDto[];
  @ApiProperty({ type: [DiskTuningDto] }) disks!: DiskTuningDto[];
  @ApiProperty({ type: LifecyclePairDto }) lifecycle!: LifecyclePairDto;
}

export class MachineTuningUpdateResponseDto {
  @ApiProperty({ type: MachineTuningDto }) tuning!: MachineTuningDto;
  @ApiProperty({ description: 'How many parts of the change were applied.' })
  applied!: number;
}

/** The adapter's values are plain data with the DTO's shape. */
export const machineTuningDto = (tuning: MachineTuning): MachineTuningDto =>
  tuning;

export const machineTuningUpdateDto = (
  result: MachineTuningResult,
): MachineTuningUpdateResponseDto => result;

// ---------- writes ----------

class NumaTuningChangeDto {
  @ApiPropertyOptional({ enum: numaModes })
  @IsOptional()
  @IsIn(numaModes)
  mode?: NumaMode;

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1024)
  @IsInt({ each: true })
  @Min(0, { each: true })
  nodeset?: number[];
}

class InterfaceBandwidthChangeDto {
  @ApiProperty({ description: 'The interface’s MAC address.' })
  @IsString()
  @Matches(/^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){5}$/)
  mac!: string;

  @ApiPropertyOptional({
    type: BandwidthLimitsDto,
    nullable: true,
    description: 'Null removes the limit.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @ValidateNested()
  @Type(() => BandwidthLimitsDto)
  inbound?: BandwidthLimitsDto | null;

  @ApiPropertyOptional({
    type: BandwidthLimitsDto,
    nullable: true,
    description: 'Null removes the limit.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @ValidateNested()
  @Type(() => BandwidthLimitsDto)
  outbound?: BandwidthLimitsDto | null;
}

class DiskIoTuneChangeDto {
  @ApiProperty({ description: 'The disk’s target, such as `vda`.' })
  @IsString()
  @Matches(/^[a-z][a-z0-9]{0,31}$/)
  target!: string;

  @ApiPropertyOptional(
    numberMap(blockIoLimits, { description: 'Limits by name; 0 removes one.' }),
  )
  @IsOptional()
  limits?: Partial<Record<BlockIoLimit, number>>;

  @ApiPropertyOptional({
    description: 'A throttle group the disk shares its limits with.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  groupName?: string;
}

class LifecycleChangeDto {
  @ApiPropertyOptional({ enum: lifecycleActions })
  @IsOptional()
  @IsIn(lifecycleActions)
  poweroff?: LifecycleAction;

  @ApiPropertyOptional({ enum: lifecycleActions })
  @IsOptional()
  @IsIn(lifecycleActions)
  reboot?: LifecycleAction;

  @ApiPropertyOptional({ enum: lifecycleActions })
  @IsOptional()
  @IsIn(lifecycleActions)
  crash?: LifecycleAction;
}

/** Tuning changes applied together in one scope; what is left out stays as it is. */
export class UpdateMachineTuningDto {
  @ApiProperty({
    enum: tuningScopes,
    description:
      '`live` changes the running machine, `config` its next start, `both` each.',
  })
  @IsIn(tuningScopes)
  scope!: TuningScope;

  @ApiPropertyOptional({
    description: 'Virtual CPUs to enable, up to the maximum.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  vcpus?: number;

  @ApiPropertyOptional({ type: [VcpuPinDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => VcpuPinDto)
  vcpuPins?: VcpuPinDto[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'Host CPUs for QEMU’s own threads.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CPUS)
  @IsInt({ each: true })
  @Min(0, { each: true })
  emulatorPin?: number[];

  @ApiPropertyOptional({ type: [IothreadPinDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => IothreadPinDto)
  iothreadPins?: IothreadPinDto[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'I/O thread ids to add.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsInt({ each: true })
  @Min(1, { each: true })
  addIothreads?: number[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'I/O thread ids to remove.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsInt({ each: true })
  @Min(1, { each: true })
  removeIothreads?: number[];

  @ApiPropertyOptional({
    description: 'The guest memory the balloon sets, in KiB.',
  })
  @IsOptional()
  @IsInt()
  @Min(1024)
  memoryKib?: number;

  @ApiPropertyOptional({
    description: 'Seconds between guest memory statistics; 0 stops them.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  memoryStatsPeriod?: number;

  @ApiPropertyOptional(numberMap(schedulerFields))
  @IsOptional()
  scheduler?: Partial<Record<SchedulerField, number>>;

  @ApiPropertyOptional(
    numberMap(memoryLimitFields, {
      nullableValues: true,
      description: 'KiB; null is unlimited.',
    }),
  )
  @IsOptional()
  memoryLimits?: Partial<Record<MemoryLimitField, number | null>>;

  @ApiPropertyOptional({ type: NumaTuningChangeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => NumaTuningChangeDto)
  numa?: NumaTuningChangeDto;

  @ApiPropertyOptional({ type: [InterfaceBandwidthChangeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => InterfaceBandwidthChangeDto)
  interfaces?: InterfaceBandwidthChangeDto[];

  @ApiPropertyOptional({ type: [DiskIoTuneChangeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => DiskIoTuneChangeDto)
  disks?: DiskIoTuneChangeDto[];

  @ApiPropertyOptional({ type: LifecycleChangeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LifecycleChangeDto)
  lifecycle?: LifecycleChangeDto;
}

const limitsOf = (value: BandwidthLimitsDto | null): BandwidthLimits | null => {
  if (value === null) return null;
  return {
    average: value.average,
    peak: value.peak,
    burst: value.burst,
    ...(value.floor === undefined ? {} : { floor: value.floor }),
  };
};

/** The change as the service takes it; maps hold only known keys with whole numbers. */
export const machineTuningChangeOf = (
  dto: UpdateMachineTuningDto,
): MachineTuningChange => ({
  scope: dto.scope,
  ...(dto.vcpus === undefined ? {} : { vcpus: dto.vcpus }),
  ...(dto.vcpuPins
    ? { vcpuPins: dto.vcpuPins.map(({ vcpu, cpus }) => ({ vcpu, cpus })) }
    : {}),
  ...(dto.emulatorPin ? { emulatorPin: dto.emulatorPin } : {}),
  ...(dto.iothreadPins
    ? { iothreadPins: dto.iothreadPins.map(({ id, cpus }) => ({ id, cpus })) }
    : {}),
  ...(dto.addIothreads ? { addIothreads: dto.addIothreads } : {}),
  ...(dto.removeIothreads ? { removeIothreads: dto.removeIothreads } : {}),
  ...(dto.memoryKib === undefined ? {} : { memoryKib: dto.memoryKib }),
  ...(dto.memoryStatsPeriod === undefined
    ? {}
    : { memoryStatsPeriod: dto.memoryStatsPeriod }),
  ...(dto.scheduler
    ? {
        scheduler: pickNumbers(
          dto.scheduler,
          schedulerFields,
          false,
        ) as Partial<Record<SchedulerField, number>>,
      }
    : {}),
  ...(dto.memoryLimits
    ? { memoryLimits: pickNumbers(dto.memoryLimits, memoryLimitFields, true) }
    : {}),
  ...(dto.numa
    ? {
        numa: {
          ...(dto.numa.mode ? { mode: dto.numa.mode } : {}),
          ...(dto.numa.nodeset ? { nodeset: dto.numa.nodeset } : {}),
        },
      }
    : {}),
  ...(dto.interfaces
    ? {
        interfaces: dto.interfaces.map((entry) => ({
          mac: entry.mac.toLowerCase(),
          ...(entry.inbound === undefined
            ? {}
            : { inbound: limitsOf(entry.inbound) }),
          ...(entry.outbound === undefined
            ? {}
            : { outbound: limitsOf(entry.outbound) }),
        })),
      }
    : {}),
  ...(dto.disks
    ? {
        disks: dto.disks.map((entry) => ({
          target: entry.target,
          ...(entry.limits
            ? {
                limits: pickNumbers(
                  entry.limits,
                  blockIoLimits,
                  false,
                ) as Partial<Record<BlockIoLimit, number>>,
              }
            : {}),
          ...(entry.groupName ? { groupName: entry.groupName } : {}),
        })),
      }
    : {}),
  ...(dto.lifecycle
    ? {
        lifecycle: {
          ...(dto.lifecycle.poweroff
            ? { poweroff: dto.lifecycle.poweroff }
            : {}),
          ...(dto.lifecycle.reboot ? { reboot: dto.lifecycle.reboot } : {}),
          ...(dto.lifecycle.crash ? { crash: dto.lifecycle.crash } : {}),
        },
      }
    : {}),
});
