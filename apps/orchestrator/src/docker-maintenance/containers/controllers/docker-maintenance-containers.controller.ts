import {
  Inject,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerContainerDetailsSchema,
  dockerContainerLogSchema,
  dockerContainerSchema,
  dockerContainerStartSchema,
  dockerContainerStatsSchema,
  dockerContainerStopSchema,
  dockerContainerSummarySchema,
  dockerRemovalSchema,
  type DockerContainer,
  type DockerContainerLog,
  type DockerContainerStart,
  type DockerContainerStats,
  type DockerContainerStop,
  type DockerContainerSummary,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from '../utils/platform-log-query';
import { DockerMaintenanceContainerQueryService } from '../services/docker-maintenance-container-query.service';
import { DockerMaintenanceContainerCommandService } from '../services/docker-maintenance-container-command.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/containers')
export class DockerMaintenanceContainersController {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    private readonly queries: DockerMaintenanceContainerQueryService,
    private readonly commands: DockerMaintenanceContainerCommandService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker containers visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerContainerSchema) })
  async listContainers(): Promise<DockerContainer[]> {
    return this.queries.listContainers();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker container details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerContainerDetailsSchema })
  async getContainer(@Param('id') id: string) {
    return this.queries.getContainer(id);
  }

  @Get(':id/summary')
  @ApiOperation({
    summary: 'Read a Docker container summary for logs and terminal views.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerSummarySchema })
  getContainerSummary(
    @Param('id') id: string,
  ): Promise<DockerContainerSummary> {
    return this.queries.getContainerSummary(id);
  }

  @Get(':id/logs')
  @ApiOperation({
    summary: 'Read recent Docker logs for a platform container.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerLogSchema })
  getContainerLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
    @Query('sinceSeconds') sinceSeconds?: string,
  ): Promise<DockerContainerLog> {
    return this.containers.getPlatformContainerLogs(
      id,
      parsePlatformLogTail(tail),
      parsePlatformLogWindow(sinceSeconds),
    );
  }

  @Get(':id/stats')
  @ApiOperation({ summary: 'Read live Docker stats for a platform container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStatsSchema })
  getContainerStats(@Param('id') id: string): Promise<DockerContainerStats> {
    return this.containers.getPlatformContainerStats(id);
  }

  @Post(':id/start')
  @ApiOperation({
    summary:
      'Start a stopped platform Docker container. Device runtimes start from their device.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerStartSchema })
  startContainer(@Param('id') id: string): Promise<DockerContainerStart> {
    return this.commands.start(id);
  }

  @Post(':id/stop')
  @ApiOperation({ summary: 'Stop a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStopSchema })
  stopContainer(@Param('id') id: string): Promise<DockerContainerStop> {
    return this.commands.stop(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeContainer(
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.commands.remove(id, force === 'true');
  }
}
