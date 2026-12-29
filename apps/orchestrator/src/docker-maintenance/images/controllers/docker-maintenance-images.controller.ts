import {
  Inject,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerRemovalSchema,
  imageUpdateCheckSchema,
  type DockerImageDetails,
  type DockerImageUpdateState,
  type DockerInventoryImage,
  type DockerRemoval,
  type ImageUpdateCheck,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import { DockerImageUpdateService } from '../services/docker-image-update.service';
import {
  DockerMaintenanceImageQueryService,
  type PlatformInventoryImage,
  type PlatformInventoryImageDetails,
} from '../services/docker-maintenance-image-query.service';
import { DockerHostIdPipe, isLocalHost } from '../../hosts/docker-host-id';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

type OwnImage = PlatformInventoryImage & DockerImageUpdateState;

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/images')
export class DockerMaintenanceImagesController {
  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    private readonly inventory: DockerMaintenanceImageQueryService,
    private readonly updates: DockerImageUpdateService,
    private readonly remoteQueries: RemoteDockerQueryService,
    private readonly remoteCommands: RemoteDockerCommandService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker images visible to the platform with the devices configured to run them.',
  })
  @ApiOkResponse({ standardSchema: z.array(dockerInventoryImageSchema) })
  async listImages(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<(DockerInventoryImage | OwnImage)[]> {
    return this.updates.withUpdates(
      hostId,
      isLocalHost(hostId)
        ? await this.inventory.listImages()
        : await this.remoteQueries.listImages(hostId),
    );
  }

  @Post('check')
  @ApiOperation({
    summary: 'Ask the registries for newer versions of the images of a host.',
  })
  @ApiOkResponse({ standardSchema: imageUpdateCheckSchema })
  checkForUpdates(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<ImageUpdateCheck> {
    return this.updates.check(hostId);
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
  ): Promise<
    | DockerImageDetails
    | (Omit<PlatformInventoryImageDetails, 'image'> & {
        image: DockerInventoryImage | OwnImage;
      })
  > {
    const reference = decodeURIComponent(id);
    const details = isLocalHost(hostId)
      ? await this.inventory.getImage(reference)
      : await this.remoteQueries.getImage(hostId, reference);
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
    const image = decodeURIComponent(id);
    if (!isLocalHost(hostId))
      return this.remoteCommands.removeImage(hostId, image, force === 'true');
    return this.images.removePlatformImage(image, force === 'true');
  }
}
