import {
  Inject,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  DockerPlatformContainerDetailsDto,
  DockerPlatformContainerDto,
  DockerPlatformContainerLogDto,
  DockerPlatformContainerStatsDto,
  DockerPlatformContainerSummaryDto,
  DockerPlatformRemovalResponseDto,
  DockerPlatformStartResponseDto,
  DockerPlatformStopResponseDto,
} from '../../dto/docker-maintenance-response.dto';
import { RequestRejectedInterceptor } from '../../../common/errors/request-rejected.interceptor';
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from '../utils/platform-log-query';
import { DockerMaintenanceContainerQueryService } from '../services/docker-maintenance-container-query.service';
import { DockerMaintenanceContainerCommandService } from '../services/docker-maintenance-container-command.service';

@ApiTags('platform-docker')
@Controller('platform/docker/containers')
@UseInterceptors(RequestRejectedInterceptor)
export class DockerMaintenanceContainersController {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    private readonly queries: DockerMaintenanceContainerQueryService,
    private readonly commands: DockerMaintenanceContainerCommandService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker containers visible to the platform.' })
  @ApiOkResponse({ type: [DockerPlatformContainerDto] })
  async listContainers() {
    return this.queries.listContainers();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker container details and relationships.' })
  @ApiOkResponse({ type: DockerPlatformContainerDetailsDto })
  async getContainer(@Param('id') id: string) {
    return this.queries.getContainer(id);
  }

  @Get(':id/summary')
  @ApiOperation({
    summary: 'Read a Docker container summary for logs and terminal views.',
  })
  @ApiOkResponse({ type: DockerPlatformContainerSummaryDto })
  getContainerSummary(@Param('id') id: string) {
    return this.queries.getContainerSummary(id);
  }

  @Get(':id/logs')
  @ApiOperation({
    summary: 'Read recent Docker logs for a platform container.',
  })
  @ApiOkResponse({ type: DockerPlatformContainerLogDto })
  getContainerLogs(
    @Param('id') id: string,
    @Query('tail') tail?: string,
    @Query('sinceSeconds') sinceSeconds?: string,
  ) {
    return this.containers.getPlatformContainerLogs(
      id,
      parsePlatformLogTail(tail),
      parsePlatformLogWindow(sinceSeconds),
    );
  }

  @Get(':id/stats')
  @ApiOperation({ summary: 'Read live Docker stats for a platform container.' })
  @ApiOkResponse({ type: DockerPlatformContainerStatsDto })
  getContainerStats(@Param('id') id: string) {
    return this.containers.getPlatformContainerStats(id);
  }

  @Post(':id/start')
  @ApiOperation({
    summary:
      'Start a stopped platform Docker container. Device runtimes start from their device.',
  })
  @ApiOkResponse({ type: DockerPlatformStartResponseDto })
  startContainer(@Param('id') id: string) {
    return this.commands.start(id);
  }

  @Post(':id/stop')
  @ApiOperation({ summary: 'Stop a Docker container.' })
  @ApiOkResponse({ type: DockerPlatformStopResponseDto })
  stopContainer(@Param('id') id: string) {
    return this.commands.stop(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker container.' })
  @ApiOkResponse({ type: DockerPlatformRemovalResponseDto })
  removeContainer(@Param('id') id: string, @Query('force') force?: string) {
    return this.commands.remove(id, force === 'true');
  }
}
