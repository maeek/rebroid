import { Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import {
  type DockerImageDetails,
  type DockerInventoryImage,
  type DockerRemoval,
  type ImageUpdateCheck,
} from '@rebroid/core/contracts/docker';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { DockerImageUpdateService } from '../services/docker-image-update.service';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/images')
export class DockerMaintenanceImagesController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    private readonly updates: DockerImageUpdateService,
  ) {}

  @Get()
  async listImages(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerInventoryImage[]> {
    return this.updates.withUpdates(
      hostId,
      await this.hosts.of(hostId).images.list(),
    );
  }

  @Post('check')
  checkForUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ImageUpdateCheck> {
    return this.updates.check(hostId, { startedByUserId });
  }

  /**
   * Read Docker image details with the containers that use it and the devices
   * configured to run it.
   */
  @Get(':id')
  async getImage(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerImageDetails> {
    const details = await this.hosts
      .of(hostId)
      .images.get(decodeURIComponent(id));
    const [image] = this.updates.withUpdates(hostId, [details.image]);
    return { ...details, image };
  }

  @Delete(':id')
  removeImage(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.hosts
      .changes(hostId, byApiToken)
      .images.remove(decodeURIComponent(id), force === 'true');
  }
}
