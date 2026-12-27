import {
  logLevelSettingsSchema,
  updateLogLevelsSchema,
  type LogLevelSettings,
  type UpdateLogLevels,
} from '@rebroid/core/contracts/logging';
import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { LogLevelService } from '../services/log-level.service';

@ApiTags('logging')
@Controller('platform/logging')
export class LogLevelController {
  constructor(private readonly logLevel: LogLevelService) {}

  @Get()
  @ApiOkResponse({ standardSchema: logLevelSettingsSchema })
  read(): LogLevelSettings {
    return this.logLevel.snapshot();
  }

  @Put()
  @ApiOkResponse({ standardSchema: logLevelSettingsSchema })
  update(
    @Body({ schema: updateLogLevelsSchema }) dto: UpdateLogLevels,
  ): Promise<LogLevelSettings> {
    return this.logLevel.update(dto.services);
  }
}
