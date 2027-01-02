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
  measureVolumeSizesSchema,
  type DockerRemoval,
  type DockerVolume,
  type DockerVolumeSizeCancel,
  type DockerVolumeSizeRefresh,
  type MeasureVolumeSizes,
} from '@rebroid/core/contracts/docker';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/volumes')
export class DockerMaintenanceVolumesController {
  constructor(
    private readonly hosts: DockerHostResourcesService,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly sizes: DockerVolumeSizesPort,
  ) {}

  /** List Docker volumes with their last measured sizes. Never measures. */
  @Get()
  listVolumes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerVolume[]> {
    return this.hosts.of(hostId).volumes.list();
  }

  /**
   * Measure the sizes of the given volumes, or of every volume, in the
   * background without waiting. Responds 503 when the host has nothing to
   * measure with.
   */
  @Post('sizes/refresh')
  @HttpCode(202)
  refreshSizes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Body({ schema: measureVolumeSizesSchema })
    { volumeNames }: MeasureVolumeSizes,
  ): Promise<DockerVolumeSizeRefresh> {
    return explainedChange(
      this.sizes.of(hostId).requestVolumeSizeMeasurement(volumeNames),
    );
  }

  /**
   * Stop the running volume size measurement and drop the volumes waiting for
   * it. Measured volumes keep their sizes.
   */
  @Post('sizes/cancel')
  @HttpCode(200)
  cancelSizes(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): DockerVolumeSizeCancel {
    return this.sizes.of(hostId).cancelVolumeSizeMeasurement();
  }

  /**
   * Read a Docker volume with its inspect output, last measured size and the
   * containers that mount it.
   */
  @Get(':name')
  getVolume(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('name') name: string,
  ) {
    return this.hosts.of(hostId).volumes.get(name);
  }

  /**
   * Remove a Docker volume and its data. Refuses a volume that holds an
   * existing machine's data, that a container mounts, or whose size is being
   * measured.
   */
  @Delete(':name')
  removeVolume(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('name') name: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerRemoval> {
    return this.hosts.changes(hostId, byApiToken).volumes.remove(name);
  }
}
