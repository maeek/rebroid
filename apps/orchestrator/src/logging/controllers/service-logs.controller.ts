import {
  serviceLogsQuerySchema,
  serviceLogsSchema,
  type ServiceLogs,
  type ServiceLogsQuery,
} from '@rebroid/core/contracts/logging';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ServiceLogsService } from '../services/service-logs.service';

@ApiTags('logging')
@Controller('platform/logging/entries')
export class ServiceLogsController {
  constructor(private readonly logs: ServiceLogsService) {}

  @Get()
  @ApiOperation({
    summary: "Read the newest log lines of Rebroid's service containers.",
  })
  @ApiOkResponse({ standardSchema: serviceLogsSchema })
  read(
    @Query({ schema: serviceLogsQuerySchema }) query: ServiceLogsQuery,
  ): Promise<ServiceLogs> {
    return this.logs.read(query.tail, query.sinceSeconds);
  }
}
