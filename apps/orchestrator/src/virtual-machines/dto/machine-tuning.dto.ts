import { ApiProperty, type ApiPropertyOptions } from '@nestjs/swagger';
import {
  blockIoLimitFields,
  lifecycleActions,
  memoryLimitFields,
  numaModes,
  schedulerFields,
  type UpdateMachineTuning,
} from '@rebroid/core/virtual-machines/tuning';
import type {
  BlockIoLimit,
  MachineTuning,
  MemoryLimitField,
  SchedulerField,
} from '@rebroid/libvirt-adapter/contracts';
import type {
  MachineTuningChange,
  MachineTuningResult,
} from '../tuning/machine-tuning.service';

type NumaMode = (typeof numaModes)[number];
type LifecycleAction = (typeof lifecycleActions)[number];

/** An object of whole numbers by name, as the OpenAPI document describes it. */
const numberMap = (
  keys: readonly string[],
  options: { nullableValues?: boolean; nullable?: boolean } = {},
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
  }) as ApiPropertyOptions;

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

class VcpuPinDto {
  @ApiProperty() vcpu!: number;

  @ApiProperty({ type: [Number] })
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

class IothreadPinDto {
  @ApiProperty() id!: number;

  @ApiProperty({ type: [Number] })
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

class BandwidthLimitsDto {
  @ApiProperty({ description: 'Average rate in KiB/s; at least 1.' })
  average!: number;

  @ApiProperty({ description: 'Peak rate in KiB/s; 0 when not set.' })
  peak!: number;

  @ApiProperty({ description: 'Burst size in KiB; 0 when not set.' })
  burst!: number;

  @ApiProperty({
    required: false,
    description: 'Inbound only: the guaranteed rate in KiB/s.',
  })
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
  @ApiProperty(numberMap(blockIoLimitFields))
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

/** The change as the service takes it. */
export const machineTuningChangeOf = ({
  interfaces,
  disks,
  ...change
}: UpdateMachineTuning): MachineTuningChange => ({
  ...change,
  interfaces: interfaces?.map(({ mac, ...bandwidth }) => ({
    mac: mac.toLowerCase(),
    ...bandwidth,
  })),
  disks: disks?.map(({ groupName, ...disk }) => ({
    ...disk,
    ...(groupName && { groupName }),
  })),
});
