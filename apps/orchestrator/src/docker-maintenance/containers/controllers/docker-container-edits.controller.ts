import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  copyContainerSchema,
  startContainerEditSchema,
  type ContainerCopy,
  type ContainerSettings,
  type CopyContainer,
  type StartContainerEdit,
  type StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';

/** Edits and copies of ordinary containers. A request holds the values of variables, so it is never logged. */
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId')
export class DockerContainerEditsController {
  constructor(private readonly hosts: DockerHostResourcesService) {}

  /**
   * Read what an edit or a copy of an ordinary container starts from, with the
   * values of its environment.
   */
  @Get('containers/:id/settings')
  getSettings(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<ContainerSettings> {
    return explainedChange(this.hosts.of(hostId).containers.settings(id));
  }

  /**
   * Replace an ordinary container by one with other settings, or bring it back
   * when the new one fails. Its progress is that of a container update.
   */
  @Post('container-edits')
  startEdit(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: startContainerEditSchema })
    { containerId, ...edit }: StartContainerEdit,
    @ByApiToken() byApiToken: boolean,
  ): Promise<StartedContainerUpdate> {
    return explainedChange(
      this.changesOf(hostId, byApiToken).startEdit(containerId, edit),
    );
  }

  @Post('containers/:id/copies')
  copyContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: copyContainerSchema }) copy: CopyContainer,
    @ByApiToken() byApiToken: boolean,
  ): Promise<ContainerCopy> {
    return explainedChange(this.changesOf(hostId, byApiToken).copy(id, copy));
  }

  private changesOf(hostId: string, byApiToken: boolean) {
    return this.hosts.changes(hostId, byApiToken).containers;
  }
}
