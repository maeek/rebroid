import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { LogLevelDto, UpdateLogLevelsDto } from '../dto/log-level.dto';
import { LogLevelService } from '../services/log-level.service';

@ApiTags('logging')
@Controller('platform/logging')
export class LogLevelController {
  constructor(private readonly logLevel: LogLevelService) {}

  @Get()
  @ApiOkResponse({ type: LogLevelDto })
  read(): LogLevelDto {
    return this.logLevel.snapshot();
  }

  @Put()
  @ApiOkResponse({ type: LogLevelDto })
  update(@Body() dto: UpdateLogLevelsDto): Promise<LogLevelDto> {
    return this.logLevel.update(dto.services);
  }
}
