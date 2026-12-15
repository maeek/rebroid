import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  ValidateNested,
} from 'class-validator';
import {
  adjustableLogServices,
  logLevels,
  type AdjustableLogService,
  type LogLevel,
} from '@rebroid/core/logging/log-level';

export class ServiceLogLevelDto {
  @ApiProperty({ enum: adjustableLogServices })
  @IsIn(adjustableLogServices)
  service!: AdjustableLogService;

  @ApiProperty({ enum: logLevels })
  @IsIn(logLevels)
  level!: LogLevel;
}

export class UpdateLogLevelsDto {
  @ApiProperty({ type: [ServiceLogLevelDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(adjustableLogServices.length)
  @ValidateNested({ each: true })
  @Type(() => ServiceLogLevelDto)
  services!: ServiceLogLevelDto[];
}

export class LogLevelDto {
  @ApiProperty({
    enum: logLevels,
    description:
      'The level from REBROID_LOG_LEVEL that services start with until a level is saved for them.',
  })
  startupLevel!: LogLevel;

  @ApiProperty({
    type: [ServiceLogLevelDto],
    description: 'The level each adjustable service runs at now.',
  })
  services!: ServiceLogLevelDto[];
}
