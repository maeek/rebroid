import {
  Body,
  Inject,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  automaticUpdateSchema,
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
  setAutomaticUpdateSchema,
  type AutomaticUpdate,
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
  type SetAutomaticUpdate,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
  type PlatformContainerAction,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from '../utils/platform-log-query';
import { DockerMaintenanceContainerQueryService } from '../services/docker-maintenance-container-query.service';
import { AutomaticUpdateSettingsService } from '../../automatic-updates/automatic-update-settings.service';
import { ContainerMetricsService } from '../../metrics/container-metrics.service';
import { DockerContainerUpdateService } from '../services/docker-container-update.service';
import { DockerMaintenanceContainerCommandService } from '../services/docker-maintenance-container-command.service';
import { DockerHostIdPipe, isLocalHost } from '../../hosts/docker-host-id';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/containers')
export class DockerMaintenanceContainersController {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    private readonly queries: DockerMaintenanceContainerQueryService,
    private readonly commands: DockerMaintenanceContainerCommandService,
    private readonly remoteQueries: RemoteDockerQueryService,
    private readonly remoteCommands: RemoteDockerCommandService,
    private readonly updates: DockerContainerUpdateService,
    private readonly metrics: ContainerMetricsService,
    private readonly automatic: AutomaticUpdateSettingsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker containers visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerContainerRowSchema) })
  listContainers(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerContainerRow[]> {
    const list = async () =>
      this.automatic.withAutomatic(
        hostId,
        await this.updates.withUpdates(
          hostId,
          isLocalHost(hostId)
            ? await this.queries.listContainers()
            : await this.remoteQueries.listContainers(hostId),
        ),
      );
    return this.metrics.withUsage(hostId, list());
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker container details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerContainerDetailsSchema })
  async getContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    return this.automatic.withSetting(
      hostId,
      isLocalHost(hostId)
        ? await this.queries.getContainer(id)
        : await this.remoteQueries.getContainer(hostId, id),
    );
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

  @Get(':id/processes')
  @ApiOperation({ summary: 'List the processes of a running container.' })
  @ApiOkResponse({ standardSchema: dockerContainerProcessesSchema })
  getContainerProcesses(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerProcesses> {
    if (!isLocalHost(hostId))
      return this.remoteQueries.getContainerProcesses(hostId, id);
    return this.containers.getPlatformContainerProcesses(id);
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

  @Post(':id/restart')
  @ApiOperation({
    summary: 'Restart an ordinary Docker container, or start one that is off.',
  })
  @ApiOkResponse({ standardSchema: dockerContainerChangeSchema })
  restartContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerChange> {
    return this.change(hostId, id, 'restart');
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
    return this.change(hostId, id, 'kill');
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
    return this.change(hostId, id, 'pause');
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
    return this.change(hostId, id, 'unpause');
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
    return this.automatic.whileRenaming(hostId, id, name, () =>
      isLocalHost(hostId)
        ? this.commands.rename(id, name)
        : this.remoteCommands.renameContainer(hostId, id, name),
    );
  }

  @Put(':id/automatic-updates')
  @ApiOperation({
    summary:
      'Choose whether an ordinary Docker container is updated every night, and how long a new image has to wait.',
  })
  @ApiOkResponse({ standardSchema: automaticUpdateSchema })
  setAutomaticUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: setAutomaticUpdateSchema }) settings: SetAutomaticUpdate,
  ): Promise<AutomaticUpdate> {
    return this.automatic.set(hostId, id, settings);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker container.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.automatic.whileRemoving(hostId, id, () =>
      isLocalHost(hostId)
        ? this.commands.remove(id, force === 'true')
        : this.remoteCommands.removeContainer(hostId, id, force === 'true'),
    );
  }

  private change(hostId: string, id: string, action: PlatformContainerAction) {
    if (!isLocalHost(hostId))
      return this.remoteCommands.changeContainer(hostId, id, action);
    return this.commands.change(id, action);
  }
}
