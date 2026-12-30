import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerContainerChangeSchema,
  dockerContainerDetailsSchema,
  dockerContainerLogSchema,
  dockerContainerProcessesSchema,
  dockerContainerRowSchema,
  dockerContainerStartSchema,
  dockerContainerStatsSchema,
  dockerContainerStopSchema,
  dockerContainerSummarySchema,
  dockerRemovalSchema,
  renameDockerContainerSchema,
  type DockerContainerRow,
  type DockerContainerChange,
  type DockerContainerLog,
  type DockerContainerProcesses,
  type DockerContainerStart,
  type DockerContainerStats,
  type DockerContainerStop,
  type DockerContainerSummary,
  type DockerRemoval,
  type RenameDockerContainer,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from '../utils/platform-log-query';
import { ContainerMetricsService } from '../../metrics/container-metrics.service';
import { DockerContainerUpdateService } from '../services/docker-container-update.service';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/containers')
export class DockerMaintenanceContainersController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    private readonly updates: DockerContainerUpdateService,
    private readonly metrics: ContainerMetricsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker containers visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerContainerRowSchema) })
  listContainers(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerContainerRow[]> {
    const list = async () =>
      this.updates.withUpdates(hostId, await this.containersOf(hostId).list());
    return this.metrics.withUsage(hostId, list());
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker container details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerContainerDetailsSchema })
  getContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    return this.containersOf(hostId).get(id);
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
    return this.containersOf(hostId).summary(id);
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
    return this.containersOf(hostId).logs(id, lines, window);
  }

  @Get(':id/stats')
  @ApiOperation({ summary: 'Read live Docker stats for a platform container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStatsSchema })
  getContainerStats(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStats> {
    return this.containersOf(hostId).stats(id);
  }

  @Get(':id/processes')
  @ApiOperation({ summary: 'List the processes of a running container.' })
  @ApiOkResponse({ standardSchema: dockerContainerProcessesSchema })
  getContainerProcesses(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerProcesses> {
    return this.containersOf(hostId).processes(id);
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
    return this.containersOf(hostId).start(id);
  }

  @Post(':id/stop')
  @ApiOperation({ summary: 'Stop a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerContainerStopSchema })
  stopContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStop> {
    return this.containersOf(hostId).stop(id);
  }

  @Post(':id/restart')
  @ApiOperation({
    summary: 'Restart an ordinary Docker container, or start one that is off.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  restartContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerChange> {
    return this.containersOf(hostId).change(id, 'restart');
  }

  @Post(':id/kill')
  @ApiOperation({
    summary: 'End an ordinary Docker container at once.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  killContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerChange> {
    return this.containersOf(hostId).change(id, 'kill');
  }

  @Post(':id/pause')
  @ApiOperation({
    summary: 'Pause an ordinary Docker container.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  pauseContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerChange> {
    return this.containersOf(hostId).change(id, 'pause');
  }

  @Post(':id/unpause')
  @ApiOperation({
    summary: 'Resume a paused Docker container.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  unpauseContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerChange> {
    return this.containersOf(hostId).change(id, 'unpause');
  }

  @Post(':id/rename')
  @ApiOperation({ summary: 'Rename an ordinary Docker container.' })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  renameContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: renameDockerContainerSchema })
    { name }: RenameDockerContainer,
  ): Promise<DockerContainerChange> {
    return this.containersOf(hostId).rename(id, name);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.containersOf(hostId).remove(id, force === 'true');
  }

  private containersOf(hostId: string) {
    return this.hosts.of(hostId).containers;
  }
}
