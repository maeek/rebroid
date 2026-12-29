import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  containerMetricsSchema,
  metricRangeQuerySchema,
  type ContainerMetrics,
  type MetricRangeQuery,
} from '@rebroid/core/contracts/metrics';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { DockerHostIdPipe } from '../hosts/docker-host-id';
import { ContainerMetricsService } from './container-metrics.service';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/containers/:id/metrics')
export class ContainerMetricsController {
  constructor(private readonly containers: ContainerMetricsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Read what a container used before. Another container of the same name on the same host continues its history.',
  })
  @ApiOkResponse({ standardSchema: containerMetricsSchema })
  read(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query({ schema: metricRangeQuerySchema }) { range }: MetricRangeQuery,
  ): Promise<ContainerMetrics> {
    return this.containers.metrics(hostId, id, range);
  }
}
