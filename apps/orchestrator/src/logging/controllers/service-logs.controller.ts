import {
  serviceLogsQuerySchema,
  type ServiceLogs,
  type ServiceLogsQuery,
} from '@rebroid/core/contracts/logging';
import { Controller, Get, Query } from '@nestjs/common';
import { ServiceLogsService } from '../services/service-logs.service';

@Controller('platform/logging/entries')
export class ServiceLogsController {
  constructor(private readonly logs: ServiceLogsService) {}

  @Get()
  read(
    @Query({ schema: serviceLogsQuerySchema }) query: ServiceLogsQuery,
  ): Promise<ServiceLogs> {
    return this.logs.read(query.tail, query.sinceSeconds);
  }
}
