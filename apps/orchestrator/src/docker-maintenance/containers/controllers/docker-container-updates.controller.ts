import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  startContainerUpdateSchema,
  type ContainerUpdate,
  type ContainerUpdateCheck,
  type StartContainerUpdate,
  type StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerContainerUpdateService } from '../services/docker-container-update.service';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/container-updates')
export class DockerContainerUpdatesController {
  constructor(private readonly updates: DockerContainerUpdateService) {}

  @Post('check')
  checkForUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ContainerUpdateCheck> {
    return this.updates.check(hostId, startedByUserId);
  }

  /**
   * Pull the image of an ordinary container and replace the container, or bring
   * it back when the new one fails.
   */
  @Post()
  startUpdate(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: startContainerUpdateSchema })
    { containerId }: StartContainerUpdate,
    @ByApiToken() byApiToken: boolean,
    @JobStarter() startedByUserId?: string,
  ): Promise<StartedContainerUpdate> {
    return this.updates.start(hostId, containerId, {
      byApiToken,
      startedByUserId,
    });
  }

  @Get(':id')
  getUpdate(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerUpdate> {
    return this.updates.progress(hostId, id);
  }
}
