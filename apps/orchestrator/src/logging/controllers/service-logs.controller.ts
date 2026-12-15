import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ServiceLogsDto, ServiceLogsQueryDto } from '../dto/service-logs.dto';
import { ServiceLogsService } from '../services/service-logs.service';

@ApiTags('logging')
@Controller('platform/logging/entries')
export class ServiceLogsController {
  constructor(private readonly logs: ServiceLogsService) {}

  @Get()
  @ApiOperation({
    summary: "Read the newest log lines of Rebroid's service containers.",
  })
  @ApiOkResponse({ type: ServiceLogsDto })
  read(@Query() query: ServiceLogsQueryDto): Promise<ServiceLogsDto> {
    return this.logs.read(query.tail, query.sinceSeconds);
  }
}
