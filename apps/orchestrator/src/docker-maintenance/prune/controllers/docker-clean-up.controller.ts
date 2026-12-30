import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  dockerCleanUpPreviewSchema,
  dockerCleanUpRunSchema,
  dockerCleanUpSettingsSchema,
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
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { DockerCleanUpRunService } from '../services/docker-clean-up-run.service';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/clean-up')
export class DockerCleanUpController {
  constructor(
    @Inject(DOCKER_CLEAN_UP_SETTINGS)
    private readonly settings: DockerCleanUpSettingsPort,
    @Inject(DOCKER_PLATFORM_PRUNE)
    private readonly prune: DockerPlatformPrunePort,
    private readonly runs: DockerCleanUpRunService,
  ) {}

  @Get('settings')
  @ApiOperation({
    summary: "Read what a clean-up of Docker on Rebroid's own host removes.",
  })
  @ApiOkResponse({ standardSchema: dockerCleanUpSettingsSchema })
  readSettings(): DockerCleanUpSettings {
    return this.settings.current();
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Change what a clean-up removes, also for the maintenance tasks. Removes nothing itself.',
  })
  @ApiOkResponse({ standardSchema: dockerCleanUpSettingsSchema })
  updateSettings(
    @Body({ schema: updateDockerCleanUpSettingsSchema })
    dto: DockerCleanUpSettings,
  ): Promise<DockerCleanUpSettings> {
    return this.settings.update(dto);
  }

  @Get('preview')
  @ApiOperation({
    summary: 'List what a full clean-up would remove now. Removes nothing.',
  })
  @ApiOkResponse({ standardSchema: dockerCleanUpPreviewSchema })
  preview(): Promise<DockerCleanUpPreview> {
    return this.prune.preview();
  }

  @Get('run')
  @ApiOperation({ summary: 'Read how far the last started clean-up is.' })
  @ApiOkResponse({ standardSchema: dockerCleanUpRunSchema })
  readRun(): DockerCleanUpRun {
    return this.runs.current();
  }

  @Post('run')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Remove what is listed, as far as it is still unused, in the background. Responds 409 while a clean-up runs.',
  })
  @ApiAcceptedResponse({ standardSchema: dockerCleanUpRunSchema })
  run(
    @Body({ schema: runDockerCleanUpSchema }) dto: RunDockerCleanUp,
    @JobStarter() startedByUserId?: string,
  ): DockerCleanUpRun {
    return this.runs.start(dto, startedByUserId);
  }
}
