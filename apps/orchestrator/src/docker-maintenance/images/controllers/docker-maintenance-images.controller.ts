import { Inject, Controller, Delete, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerRemovalSchema,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import { DockerMaintenanceImageQueryService } from '../services/docker-maintenance-image-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/images')
export class DockerMaintenanceImagesController {
  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    private readonly inventory: DockerMaintenanceImageQueryService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker images visible to the platform with the devices configured to run them.',
  })
  @ApiOkResponse({ standardSchema: z.array(dockerInventoryImageSchema) })
  listImages() {
    return this.inventory.listImages();
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Read Docker image details with the containers that use it and the devices configured to run it.',
  })
  @ApiOkResponse({ standardSchema: dockerImageDetailsSchema })
  getImage(@Param('id') id: string) {
    return this.inventory.getImage(decodeURIComponent(id));
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker image by encoded id or name.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeImage(
    @Param('id') id: string,
    @Query('force') force?: string,
  ): Promise<DockerRemoval> {
    return this.images.removePlatformImage(
      decodeURIComponent(id),
      force === 'true',
    );
  }
}
