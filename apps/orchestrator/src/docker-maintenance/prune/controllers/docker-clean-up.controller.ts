import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  runDockerCleanUpSchema,
  updateDockerCleanUpSettingsSchema,
  type DockerCleanUpPreview,
  type DockerCleanUpRun,
  type DockerCleanUpSettings,
  type RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import {
  DOCKER_CLEAN_UP_SETTINGS,
  type DockerCleanUpSettingsPort,
} from '../../../docker/contracts/docker-clean-up-settings.port';
import {
  DOCKER_CLEAN_UP_HOSTS,
  type DockerCleanUpHostsPort,
} from '../../../docker/contracts/docker-platform-prune.port';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerCleanUpRunService } from '../services/docker-clean-up-run.service';

@RequiresFeature('feature.docker')
@Controller('platform/docker')
export class DockerCleanUpController {
  constructor(
    @Inject(DOCKER_CLEAN_UP_SETTINGS)
    private readonly settings: DockerCleanUpSettingsPort,
    @Inject(DOCKER_CLEAN_UP_HOSTS)
    private readonly cleanUps: DockerCleanUpHostsPort,
    private readonly runs: DockerCleanUpRunService,
  ) {}

  @Get('clean-up/settings')
  readSettings(): DockerCleanUpSettings {
    return this.settings.current();
  }

  /**
   * Change what a clean-up removes, also for the maintenance tasks. Removes
   * nothing itself.
   */
  @Put('clean-up/settings')
  updateSettings(
    @Body({ schema: updateDockerCleanUpSettingsSchema })
    dto: DockerCleanUpSettings,
  ): Promise<DockerCleanUpSettings> {
    return this.settings.update(dto);
  }

  /** List what a full clean-up of a host would remove now. Removes nothing. */
  @Get('hosts/:hostId/clean-up/preview')
  preview(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerCleanUpPreview> {
    return this.cleanUps.of(hostId).preview();
  }

  @Get('hosts/:hostId/clean-up/run')
  readRun(@Param('hostId', DockerHostIdPipe) hostId: string): DockerCleanUpRun {
    return this.runs.current(hostId);
  }

  /**
   * Remove what is listed, as far as it is still unused, in the background.
   * Responds 409 while a clean-up of the host runs.
   */
  @Post('hosts/:hostId/clean-up/run')
  @HttpCode(202)
  run(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: runDockerCleanUpSchema }) dto: RunDockerCleanUp,
    @JobStarter() startedByUserId?: string,
  ): DockerCleanUpRun {
    return this.runs.start(hostId, dto, startedByUserId);
  }
}
