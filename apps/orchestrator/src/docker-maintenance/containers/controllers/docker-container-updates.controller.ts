import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  containerUpdateCheckSchema,
  containerUpdateSchema,
  startContainerUpdateSchema,
  startedContainerUpdateSchema,
  type ContainerUpdate,
  type ContainerUpdateCheck,
  type StartContainerUpdate,
  type StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerContainerUpdateService } from '../services/docker-container-update.service';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/container-updates')
export class DockerContainerUpdatesController {
  constructor(private readonly updates: DockerContainerUpdateService) {}

  @Post('check')
  @ApiOperation({
    summary: 'Ask the registries for newer images of the ordinary containers.',
  })
  @ApiOkResponse({ standardSchema: containerUpdateCheckSchema })
  checkForUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ContainerUpdateCheck> {
    return this.updates.check(hostId, startedByUserId);
  }

  @Post()
  @ApiOperation({
    summary:
      'Pull the image of an ordinary container and replace the container, or bring it back when the new one fails.',
  })
  @ApiOkResponse({ standardSchema: startedContainerUpdateSchema })
  startUpdate(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: startContainerUpdateSchema })
    { containerId }: StartContainerUpdate,
    @JobStarter() startedByUserId?: string,
  ): Promise<StartedContainerUpdate> {
    return this.updates.start(hostId, containerId, startedByUserId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read how far the update of a container is.' })
  @ApiOkResponse({ standardSchema: containerUpdateSchema })
  getUpdate(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContainerUpdate> {
    return this.updates.progress(hostId, id);
  }
}
