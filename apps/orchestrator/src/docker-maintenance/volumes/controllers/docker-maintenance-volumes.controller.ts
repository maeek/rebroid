import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  dockerRemovalSchema,
  dockerVolumeDetailsSchema,
  dockerVolumeSchema,
  dockerVolumeSizeCancelSchema,
  dockerVolumeSizeRefreshSchema,
  measureVolumeSizesSchema,
  type DockerRemoval,
  type DockerVolume,
  type DockerVolumeSizeCancel,
  type DockerVolumeSizeRefresh,
  type MeasureVolumeSizes,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import { DockerHostIdPipe, requireLocalHost } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/volumes')
export class DockerMaintenanceVolumesController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly sizes: DockerVolumeSizesPort,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker volumes with their last measured sizes. Never measures.',
  })
  @ApiOkResponse({ standardSchema: z.array(dockerVolumeSchema) })
  listVolumes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerVolume[]> {
    return this.hosts.of(hostId).volumes.list();
  }

  @Post('sizes/refresh')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Measure the sizes of the given volumes, or of every volume, in the background without waiting. Responds 503 when no helper image is available.',
  })
  @ApiBody({ required: false })
  @ApiAcceptedResponse({ standardSchema: dockerVolumeSizeRefreshSchema })
  async refreshSizes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: measureVolumeSizesSchema })
    { volumeNames }: MeasureVolumeSizes,
  ): Promise<DockerVolumeSizeRefresh> {
    requireLocalHost(hostId);
    return this.sizes.requestVolumeSizeMeasurement(volumeNames);
  }

  @Post('sizes/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Stop the running volume size measurement and drop the volumes waiting for it. Measured volumes keep their sizes.',
  })
  @ApiOkResponse({ standardSchema: dockerVolumeSizeCancelSchema })
  cancelSizes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): DockerVolumeSizeCancel {
    requireLocalHost(hostId);
    return this.sizes.cancelVolumeSizeMeasurement();
  }

  @Get(':name')
  @ApiOperation({
    summary:
      'Read a Docker volume with its inspect output, last measured size and the containers that mount it.',
  })
  @ApiOkResponse({ standardSchema: dockerVolumeDetailsSchema })
  getVolume(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('name') name: string,
  ) {
    return this.hosts.of(hostId).volumes.get(name);
  }

  @Delete(':name')
  @ApiOperation({
    summary:
      "Remove a Docker volume and its data. Refuses a volume that holds an existing machine's data, that a container mounts, or whose size is being measured.",
  })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeVolume(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('name') name: string,
  ): Promise<DockerRemoval> {
    return this.hosts.of(hostId).volumes.remove(name);
  }
}
