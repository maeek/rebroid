import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  hostMetricsSchema,
  metricRangeQuerySchema,
  type HostMetrics,
  type MetricRangeQuery,
} from '@rebroid/core/contracts/metrics';
import { z } from 'zod';
import { HostMetricsService, OWN_HOST } from './host-metrics.service';

const hostIdSchema = z.union([z.literal(OWN_HOST), z.uuid()]);

@ApiTags('platform-hosts')
@Controller('platform/hosts/:hostId/metrics')
export class HostMetricsController {
  constructor(private readonly hosts: HostMetricsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Read what a host uses now and used before. `local` is the host Rebroid runs on.',
  })
  @ApiOkResponse({ standardSchema: hostMetricsSchema })
  read(
    @Param('hostId') hostId: string,
    @Query({ schema: metricRangeQuerySchema }) { range }: MetricRangeQuery,
  ): Promise<HostMetrics> {
    if (!hostIdSchema.safeParse(hostId).success)
      throw new NotFoundException('There is no host with this id.');
    return this.hosts.metrics(hostId, range);
  }
}
