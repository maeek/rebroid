import {
  Inject,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../../docker/contracts/docker-platform-images.port';
import {
  DockerPlatformImageDetailsDto,
  DockerPlatformImageDto,
  DockerPlatformRemovalResponseDto,
} from '../../dto/docker-maintenance-response.dto';
import { RequestRejectedInterceptor } from '../../../common/errors/request-rejected.interceptor';
import { UpdateRuntimeImageMetadataDto } from '../../dto/update-runtime-image-metadata.dto';

@ApiTags('platform-docker')
@Controller('platform/docker/images')
@UseInterceptors(RequestRejectedInterceptor)
export class DockerMaintenanceImagesController {
  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker images visible to the platform.' })
  @ApiOkResponse({ type: [DockerPlatformImageDto] })
  listImages() {
    return this.images.listPlatformImages();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker image details and relationships.' })
  @ApiOkResponse({ type: DockerPlatformImageDetailsDto })
  getImage(@Param('id') id: string) {
    return this.images.getPlatformImageDetails(decodeURIComponent(id));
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
    return this.images.updateRuntimeMetadata(decodeURIComponent(id), dto);
  }
}
