import { ApiProperty } from '@nestjs/swagger';
import type {
  MachineDiskStats,
  MachineInterfaceStats,
  MachineStats,
} from '../../libvirt/contracts/libvirt-machine-stats';
import { HostReadStatusDto } from './host-read-status.dto';

const nullableNumber = { type: Number, nullable: true } as const;

export class MachineDiskStatsDto {
  @ApiProperty({ description: 'The disk’s target device, for example `vda`.' })
  target!: string;
  @ApiProperty(nullableNumber) readBytes!: number | null;
  @ApiProperty(nullableNumber) writeBytes!: number | null;
  @ApiProperty(nullableNumber) readRequests!: number | null;
  @ApiProperty(nullableNumber) writeRequests!: number | null;
}

export class MachineInterfaceStatsDto {
  @ApiProperty({ description: 'The host device that carries the interface.' })
  target!: string;
  @ApiProperty(nullableNumber) receivedBytes!: number | null;
  @ApiProperty(nullableNumber) sentBytes!: number | null;
  @ApiProperty(nullableNumber) receivedPackets!: number | null;
  @ApiProperty(nullableNumber) sentPackets!: number | null;
}

export class MachineMemoryStatsDto {
  @ApiProperty(nullableNumber) currentBytes!: number | null;
  @ApiProperty(nullableNumber) maximumBytes!: number | null;
  @ApiProperty(nullableNumber) availableBytes!: number | null;
  @ApiProperty({
    ...nullableNumber,
    description: 'In use by the guest; null without a guest balloon driver.',
  })
  usedBytes!: number | null;
  @ApiProperty({
    ...nullableNumber,
    description: 'Resident memory of the hypervisor process on the host.',
  })
  residentBytes!: number | null;
}

export class MachineStatsDto {
  @ApiProperty({
    description: 'When the sample was taken, in epoch milliseconds.',
  })
  sampledAtMs!: number;
  @ApiProperty({
    ...nullableNumber,
    description: 'Cumulative CPU time of all virtual CPUs, in nanoseconds.',
  })
  cpuTimeNs!: number | null;
  @ApiProperty(nullableNumber) vcpus!: number | null;
  @ApiProperty({ type: MachineMemoryStatsDto })
  memory!: MachineMemoryStatsDto;
  @ApiProperty({ type: MachineDiskStatsDto, isArray: true })
  disks!: MachineDiskStatsDto[];
  @ApiProperty({ type: MachineInterfaceStatsDto, isArray: true })
  interfaces!: MachineInterfaceStatsDto[];
}

export class MachineStatsResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: MachineStatsDto,
    nullable: true,
    description:
      'One sample of cumulative counters; null while the machine is not running.',
  })
  stats!: MachineStatsDto | null;
}

const diskDto = (disk: MachineDiskStats): MachineDiskStatsDto => ({ ...disk });
const interfaceDto = (
  item: MachineInterfaceStats,
): MachineInterfaceStatsDto => ({ ...item });

export const machineStatsDto = (stats: MachineStats): MachineStatsDto => ({
  sampledAtMs: stats.sampledAtMs,
  cpuTimeNs: stats.cpuTimeNs,
  vcpus: stats.vcpus,
  memory: { ...stats.memory },
  disks: stats.disks.map(diskDto),
  interfaces: stats.interfaces.map(interfaceDto),
});
