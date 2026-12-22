import { ApiProperty } from '@nestjs/swagger';
import { EngineReadDto } from '../../docker/contracts/engine-read.dto';

class ManagedContainerUsageDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  state!: string;

  @ApiProperty()
  status!: string;
}

export class SystemResourcesDto extends EngineReadDto {
  @ApiProperty({ type: Number, nullable: true })
  hostMemoryBytes!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  hostCpuCores!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  dockerRootAvailableBytes!: number | null;

  @ApiProperty()
  containersTotal!: number;

  @ApiProperty()
  containersRunning!: number;

  @ApiProperty()
  containersStopped!: number;

  @ApiProperty()
  managedContainersCpuUsagePercent!: number;

  @ApiProperty()
  managedContainersMemoryUsageBytes!: number;

  @ApiProperty({ type: String, nullable: true })
  containerStatsCollectedAt!: string | null;

  @ApiProperty({
    description:
      'Number of running containers represented in the usage totals.',
  })
  containerStatsSampled!: number;

  @ApiProperty({ type: [ManagedContainerUsageDto] })
  containers!: ManagedContainerUsageDto[];
}

export class SystemResourceCapacityDto extends EngineReadDto {
  @ApiProperty({ type: Number, nullable: true })
  hostMemoryBytes!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  hostCpuCores!: number | null;
}
