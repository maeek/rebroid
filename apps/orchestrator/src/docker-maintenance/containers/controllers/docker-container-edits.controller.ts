import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  containerCopySchema,
  containerSettingsSchema,
  copyContainerSchema,
  startContainerEditSchema,
  startedContainerUpdateSchema,
  type ContainerCopy,
  type ContainerSettings,
  type CopyContainer,
  type StartContainerEdit,
  type StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';

/** Edits and copies of ordinary containers. A request holds the values of variables, so it is never logged. */
@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId')
export class DockerContainerEditsController {
  constructor(private readonly hosts: DockerHostResourcesService) {}

  @Get('containers/:id/settings')
  @ApiOperation({
    summary:
      'Read what an edit or a copy of an ordinary container starts from, with the values of its environment.',
  })
  @ApiOkResponse({ standardSchema: containerSettingsSchema })
  getSettings(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<ContainerSettings> {
    return explainedChange(this.containersOf(hostId).settings(id));
  }

  @Post('container-edits')
  @ApiOperation({
    summary:
      'Replace an ordinary container by one with other settings, or bring it back when the new one fails. Its progress is that of a container update.',
  })
  @ApiOkResponse({ standardSchema: startedContainerUpdateSchema })
  startEdit(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: startContainerEditSchema })
    { containerId, ...edit }: StartContainerEdit,
  ): Promise<StartedContainerUpdate> {
    return explainedChange(
      this.containersOf(hostId).startEdit(containerId, edit),
    );
  }

  @Post('containers/:id/copies')
  @ApiOperation({
    summary: 'Create a container like an ordinary one, which stays as it is.',
  })
  @ApiOkResponse({ standardSchema: containerCopySchema })
  copyContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: copyContainerSchema }) copy: CopyContainer,
  ): Promise<ContainerCopy> {
    return explainedChange(this.containersOf(hostId).copy(id, copy));
  }

  private containersOf(hostId: string) {
    return this.hosts.of(hostId).containers;
  }
}
