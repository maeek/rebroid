import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { EngineReadDto } from '../../docker/contracts/engine-read.dto';
import {
  serviceLogComponents,
  type ServiceLogComponent,
} from '../utils/service-log-sources';

export const maxServiceLogTail = 10_000;
const maxServiceLogWindowSeconds = 30 * 24 * 60 * 60;

export class ServiceLogSourceDto {
  @ApiProperty({ enum: serviceLogComponents })
  component!: ServiceLogComponent;

  @ApiProperty()
  containerId!: string;

  @ApiProperty()
  containerName!: string;

  @ApiProperty({ description: 'The Docker state, such as running or exited.' })
  state!: string;

  @ApiProperty({ description: 'False when its logs could not be read.' })
  available!: boolean;
}

export class ServiceLogEntryDto {
  @ApiProperty({ description: 'The container that wrote the line.' })
  containerId!: string;

  @ApiProperty({ enum: ['stdout', 'stderr'] })
  stream!: 'stdout' | 'stderr';

  @ApiProperty({ type: String, nullable: true })
  timestamp!: string | null;

  @ApiProperty()
  text!: string;
}

export class ServiceLogsDto extends EngineReadDto {
  @ApiProperty()
  collectedAt!: string;

  @ApiProperty({ type: [ServiceLogSourceDto] })
  sources!: ServiceLogSourceDto[];

  @ApiProperty({
    type: [ServiceLogEntryDto],
    description: 'The newest lines across the sources, oldest first.',
  })
  entries!: ServiceLogEntryDto[];
}

export class ServiceLogsQueryDto {
  @ApiPropertyOptional({
    minimum: 1,
    maximum: maxServiceLogTail,
    description: 'The newest lines to read from each source and return.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(maxServiceLogTail)
  tail?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: maxServiceLogWindowSeconds,
    description: 'Only lines written in this many seconds, up to 30 days.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(maxServiceLogWindowSeconds)
  sinceSeconds?: number;
}
