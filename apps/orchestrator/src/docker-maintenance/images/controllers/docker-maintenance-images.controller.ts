import { Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerRemovalSchema,
  imageUpdateCheckSchema,
  type DockerImageDetails,
  type DockerInventoryImage,
  type DockerRemoval,
  type ImageUpdateCheck,
} from '@rebroid/core/contracts/docker';
import { JobStarter } from '../../../job-log/job-starter.decorator';
import { z } from 'zod';
import { DockerImageUpdateService } from '../services/docker-image-update.service';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/images')
export class DockerMaintenanceImagesController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    private readonly updates: DockerImageUpdateService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker images visible to the platform with the devices configured to run them.',
  })
  @ApiOkResponse({ standardSchema: z.array(dockerInventoryImageSchema) })
  async listImages(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerInventoryImage[]> {
    return this.updates.withUpdates(
      hostId,
      await this.hosts.of(hostId).images.list(),
    );
  }

  @Post('check')
  @ApiOperation({
    summary: 'Ask the registries for newer versions of the images of a host.',
  })
  @ApiOkResponse({ standardSchema: imageUpdateCheckSchema })
  checkForUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ImageUpdateCheck> {
    return this.updates.check(hostId, { startedByUserId });
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Read Docker image details with the containers that use it and the devices configured to run it.',
  })
  @ApiOkResponse({ standardSchema: dockerImageDetailsSchema })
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
  @ApiOperation({ summary: 'Remove a Docker image by encoded id or name.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeImage(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.hosts
      .of(hostId)
      .images.remove(decodeURIComponent(id), force === 'true');
  }
}
