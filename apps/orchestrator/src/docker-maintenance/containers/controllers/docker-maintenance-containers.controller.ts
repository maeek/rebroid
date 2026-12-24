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
import { DockerHostIdPipe, isLocalHost } from '../../hosts/docker-host-id';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller([
  'platform/docker/containers',
  'platform/docker/hosts/:hostId/containers',
])
export class DockerMaintenanceContainersController {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    private readonly queries: DockerMaintenanceContainerQueryService,
    private readonly commands: DockerMaintenanceContainerCommandService,
    private readonly remoteQueries: RemoteDockerQueryService,
    private readonly remoteCommands: RemoteDockerCommandService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker containers visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerContainerSchema) })
  async listContainers(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerContainer[]> {
    if (!isLocalHost(hostId)) return this.remoteQueries.listContainers(hostId);
    return this.queries.listContainers();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker container details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerContainerDetailsSchema })
  async getContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    if (!isLocalHost(hostId))
      return this.remoteQueries.getContainer(hostId, id);
    return this.queries.getContainer(id);
  }

  @Get(':id/summary')
  @ApiOperation({
    summary: 'Read a Docker container summary for logs and terminal views.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerSummarySchema })
  getContainerSummary(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerSummary> {
    if (!isLocalHost(hostId))
      return this.remoteQueries.getContainerSummary(hostId, id);
    return this.queries.getContainerSummary(id);
  }

  @Get(':id/logs')
  @ApiOperation({
    summary: 'Read recent Docker logs for a platform container.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerLogSchema })
  getContainerLogs(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('tail') tail?: string,
    @Query('sinceSeconds') sinceSeconds?: string,
  ): Promise<DockerContainerLog> {
    const lines = parsePlatformLogTail(tail);
    const window = parsePlatformLogWindow(sinceSeconds);
    if (!isLocalHost(hostId))
      return this.remoteQueries.getContainerLogs(hostId, id, lines, window);
    return this.containers.getPlatformContainerLogs(id, lines, window);
  }

  @Get(':id/stats')
  @ApiOperation({ summary: 'Read live Docker stats for a platform container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStatsSchema })
  getContainerStats(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStats> {
    if (!isLocalHost(hostId))
      return this.remoteQueries.getContainerStats(hostId, id);
    return this.containers.getPlatformContainerStats(id);
  }

  @Post(':id/start')
  @ApiOperation({
    summary:
      'Start a stopped platform Docker container. Device runtimes start from their device.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerStartSchema })
  startContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStart> {
    if (!isLocalHost(hostId))
      return this.remoteCommands.startContainer(hostId, id);
    return this.commands.start(id);
  }

  @Post(':id/stop')
  @ApiOperation({ summary: 'Stop a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStopSchema })
  stopContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStop> {
    if (!isLocalHost(hostId))
      return this.remoteCommands.stopContainer(hostId, id);
    return this.commands.stop(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    if (!isLocalHost(hostId))
      return this.remoteCommands.removeContainer(hostId, id, force === 'true');
    return this.commands.remove(id, force === 'true');
  }
}
