import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { logLevels, type LogLevel } from '@rebroid/core/logging/log-level';

export class UpdateLogLevelDto {
  @ApiProperty({ enum: logLevels })
  @IsIn(logLevels)
  level!: LogLevel;
}

export class LogLevelDto extends UpdateLogLevelDto {
  @ApiProperty({
    enum: logLevels,
    description: 'The level from REBROID_LOG_LEVEL that services start with.',
  })
  startupLevel!: LogLevel;
}
