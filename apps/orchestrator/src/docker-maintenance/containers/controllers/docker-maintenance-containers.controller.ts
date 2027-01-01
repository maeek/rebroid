import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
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
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from '../utils/platform-log-query';
import { ContainerMetricsService } from '../../metrics/container-metrics.service';
import { DockerContainerUpdateService } from '../services/docker-container-update.service';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/containers')
export class DockerMaintenanceContainersController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    private readonly updates: DockerContainerUpdateService,
    private readonly metrics: ContainerMetricsService,
  ) {}

  @Get()
  listContainers(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerContainerRow[]> {
    const list = async () =>
      this.updates.withUpdates(hostId, await this.containersOf(hostId).list());
    return this.metrics.withUsage(hostId, list());
  }

  @Get(':id')
  getContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    return this.containersOf(hostId).get(id);
  }

  @Get(':id/summary')
  getContainerSummary(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerSummary> {
    return this.containersOf(hostId).summary(id);
  }

  @Get(':id/logs')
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
  getContainerStats(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerStats> {
    return this.containersOf(hostId).stats(id);
  }

  @Get(':id/processes')
  getContainerProcesses(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerContainerProcesses> {
    return this.containersOf(hostId).processes(id);
  }

  /**
   * Start a stopped platform Docker container. Device runtimes start from their
   * device.
   */
  @Post(':id/start')
  startContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerStart> {
    return this.changesOf(hostId, byApiToken).start(id);
  }

  @Post(':id/stop')
  stopContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerStop> {
    return this.changesOf(hostId, byApiToken).stop(id);
  }

  @Post(':id/restart')
  restartContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerChange> {
    return this.changesOf(hostId, byApiToken).change(id, 'restart');
  }

  @Post(':id/kill')
  killContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerChange> {
    return this.changesOf(hostId, byApiToken).change(id, 'kill');
  }

  @Post(':id/pause')
  pauseContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerChange> {
    return this.changesOf(hostId, byApiToken).change(id, 'pause');
  }

  @Post(':id/unpause')
  unpauseContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerChange> {
    return this.changesOf(hostId, byApiToken).change(id, 'unpause');
  }

  @Post(':id/rename')
  renameContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: renameDockerContainerSchema })
    { name }: RenameDockerContainer,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerContainerChange> {
    return this.changesOf(hostId, byApiToken).rename(id, name);
  }

  @Delete(':id')
  removeContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.changesOf(hostId, byApiToken).remove(id, force === 'true');
  }

  private containersOf(hostId: string) {
    return this.hosts.of(hostId).containers;
  }

  private changesOf(hostId: string, byApiToken: boolean) {
    return this.hosts.changes(hostId, byApiToken).containers;
  }
}
