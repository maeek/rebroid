import {
  Inject,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import {
  DockerPlatformImageDetailsDto,
  DockerPlatformInventoryImageDto,
  DockerPlatformRemovalResponseDto,
} from '../../dto/docker-maintenance-response.dto';
import { UpdateRuntimeImageMetadataDto } from '../../dto/update-runtime-image-metadata.dto';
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
  @ApiOkResponse({ type: [DockerPlatformInventoryImageDto] })
  listImages() {
    return this.inventory.listImages();
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Read Docker image details with the containers that use it and the devices configured to run it.',
  })
  @ApiOkResponse({ type: DockerPlatformImageDetailsDto })
  getImage(@Param('id') id: string) {
    return this.inventory.getImage(decodeURIComponent(id));
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker image by encoded id or name.' })
  @ApiOkResponse({ type: DockerPlatformRemovalResponseDto })
  removeImage(@Param('id') id: string, @Query('force') force?: string) {
    return this.images.removePlatformImage(
      decodeURIComponent(id),
      force === 'true',
    );
  }

  @Patch(':id/runtime-metadata')
  @ApiOperation({ summary: 'Update Rebroid runtime metadata for an image.' })
  @ApiOkResponse({ type: DockerPlatformImageDetailsDto })
  updateRuntimeMetadata(
    @Param('id') id: string,
    @Body() dto: UpdateRuntimeImageMetadataDto,
  ) {
    return this.inventory.updateRuntimeMetadata(decodeURIComponent(id), dto);
  }
}
