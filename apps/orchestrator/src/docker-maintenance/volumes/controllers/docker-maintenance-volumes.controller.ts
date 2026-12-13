import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import {
  DockerPlatformVolumeDto,
  DockerVolumeSizeRefreshResponseDto,
} from '../../dto/docker-maintenance-response.dto';
import { DockerMaintenanceVolumeQueryService } from '../services/docker-maintenance-volume-query.service';

@ApiTags('platform-docker')
@Controller('platform/docker/volumes')
export class DockerMaintenanceVolumesController {
  constructor(
    private readonly volumes: DockerMaintenanceVolumeQueryService,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly sizes: DockerVolumeSizesPort,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List Docker volumes with cached size estimates. Never waits for a measurement.',
  })
  @ApiOkResponse({ type: [DockerPlatformVolumeDto] })
  listVolumes() {
    return this.volumes.listVolumes();
  }

  @Post('sizes/refresh')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Queue a background measurement of every volume size without waiting for it.',
  })
  @ApiAcceptedResponse({ type: DockerVolumeSizeRefreshResponseDto })
  refreshSizes() {
    return this.sizes.requestVolumeSizeRefresh();
  }
}
