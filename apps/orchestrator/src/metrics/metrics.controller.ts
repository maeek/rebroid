import { type DockerMetricsSnapshot } from '@rebroid/core/contracts/diagnostics';
import { Controller, Get, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { MetricsService } from './metrics.service';

@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  async read(@Res({ passthrough: true }) response: FastifyReply) {
    response.header('content-type', this.metrics.registry.contentType);
    return this.metrics.registry.metrics();
  }

  @Get('docker')
  dockerSnapshot(): DockerMetricsSnapshot {
    return this.metrics.dockerSnapshot();
  }
}
