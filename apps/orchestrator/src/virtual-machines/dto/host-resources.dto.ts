import { ApiProperty } from '@nestjs/swagger';
import type { HostResources } from '@rebroid/libvirt-adapter/contracts';

class HostCpuDto {
  @ApiProperty({ description: 'Cumulative user CPU time in nanoseconds.' })
  userNs!: number;
  @ApiProperty({ description: 'Cumulative kernel CPU time in nanoseconds.' })
  kernelNs!: number;
  @ApiProperty({ description: 'Cumulative idle CPU time in nanoseconds.' })
  idleNs!: number;
  @ApiProperty({
    description: 'Cumulative I/O wait CPU time in nanoseconds.',
  })
  iowaitNs!: number;
}

class HostMemoryDto {
  @ApiProperty({ description: 'Kibibytes.' }) totalKib!: number;
  @ApiProperty({ description: 'Kibibytes.' }) freeKib!: number;
  @ApiProperty({ description: 'Kibibytes.' }) buffersKib!: number;
  @ApiProperty({ description: 'Kibibytes.' }) cachedKib!: number;
}

/** A host's live CPU and memory. The CPU times are counters: subtract two samples for a load. */
export class HostResourcesDto {
  @ApiProperty({ type: String, format: 'date-time' }) collectedAt!: string;
  @ApiProperty({ description: 'Logical CPUs.' }) cpuCount!: number;
  @ApiProperty({ type: HostCpuDto }) cpu!: HostCpuDto;
  @ApiProperty({ type: HostMemoryDto }) memory!: HostMemoryDto;
}

export const hostResourcesDto = (
  resources: HostResources,
): HostResourcesDto => ({
  collectedAt: new Date(resources.collectedAtMs).toISOString(),
  cpuCount: resources.cpuCount,
  cpu: { ...resources.cpu },
  memory: { ...resources.memory },
});
