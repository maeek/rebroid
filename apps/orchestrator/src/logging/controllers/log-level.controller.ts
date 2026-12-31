import {
  updateLogLevelsSchema,
  type LogLevelSettings,
  type UpdateLogLevels,
} from '@rebroid/core/contracts/logging';
import { Body, Controller, Get, Put } from '@nestjs/common';
import { LogLevelService } from '../services/log-level.service';

@Controller('platform/logging')
export class LogLevelController {
  constructor(private readonly logLevel: LogLevelService) {}

  @Get()
  read(): LogLevelSettings {
    return this.logLevel.snapshot();
  }

  @Put()
  update(
    @Body({ schema: updateLogLevelsSchema }) dto: UpdateLogLevels,
  ): Promise<LogLevelSettings> {
    return this.logLevel.update(dto.services);
  }
}
