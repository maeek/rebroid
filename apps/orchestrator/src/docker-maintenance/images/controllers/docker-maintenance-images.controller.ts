import { Inject, Controller, Delete, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerRemovalSchema,
  type DockerImageDetails,
  type DockerInventoryImage,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import {
  DockerMaintenanceImageQueryService,
  type PlatformInventoryImage,
  type PlatformInventoryImageDetails,
} from '../services/docker-maintenance-image-query.service';
import { DockerHostIdPipe, isLocalHost } from '../../hosts/docker-host-id';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller(['platform/docker/images', 'platform/docker/hosts/:hostId/images'])
export class DockerMaintenanceImagesController {
  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    private readonly inventory: DockerMaintenanceImageQueryService,
    private readonly remoteQueries: RemoteDockerQueryService,
    private readonly remoteCommands: RemoteDockerCommandService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker images visible to the platform with the devices configured to run them.',
  })
  @ApiOkResponse({ standardSchema: z.array(dockerInventoryImageSchema) })
  listImages(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerInventoryImage[] | PlatformInventoryImage[]> {
    if (!isLocalHost(hostId)) return this.remoteQueries.listImages(hostId);
    return this.inventory.listImages();
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Read Docker image details with the containers that use it and the devices configured to run it.',
  })
  @ApiOkResponse({ standardSchema: dockerImageDetailsSchema })
  getImage(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerImageDetails | PlatformInventoryImageDetails> {
    const image = decodeURIComponent(id);
    if (!isLocalHost(hostId)) return this.remoteQueries.getImage(hostId, image);
    return this.inventory.getImage(image);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker image by encoded id or name.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeImage(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    const image = decodeURIComponent(id);
    if (!isLocalHost(hostId))
      return this.remoteCommands.removeImage(hostId, image, force === 'true');
    return this.images.removePlatformImage(image, force === 'true');
  }
}
