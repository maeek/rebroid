import { Inject, Controller, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';
import {
  DockerPruneAllResponseDto,
  DockerPruneResponseDto,
} from '../../dto/docker-maintenance-response.dto';
import { PruneImagesDto } from '../dto/prune-images.dto';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/prune')
export class DockerMaintenancePruneController {
  constructor(
    @Inject(DOCKER_PLATFORM_PRUNE)
    private readonly prune: DockerPlatformPrunePort,
  ) {}

  @Post('images')
  @ApiOperation({ summary: 'Prune unused images.' })
  @ApiCreatedResponse({ type: DockerPruneResponseDto })
  pruneImages(@Query() query: PruneImagesDto) {
    return this.prune.pruneImages(query.danglingOnly ?? true);
  }

  @Post('containers')
  @ApiOperation({ summary: 'Prune stopped containers.' })
  @ApiCreatedResponse({ type: DockerPruneResponseDto })
  pruneContainers() {
    return this.prune.pruneContainers();
  }

  @Post('networks')
  @ApiOperation({ summary: 'Prune unused networks.' })
  @ApiCreatedResponse({ type: DockerPruneResponseDto })
  pruneNetworks() {
    return this.prune.pruneNetworks();
  }

  @Post('volumes')
  @ApiOperation({ summary: 'Prune unused volumes.' })
  @ApiCreatedResponse({ type: DockerPruneResponseDto })
  pruneVolumes() {
    return this.prune.pruneVolumes();
  }

  @Post('all')
  @ApiOperation({
    summary:
      'Prune stopped containers, unused networks, dangling images, and unused volumes.',
  })
  @ApiCreatedResponse({ type: DockerPruneAllResponseDto })
  pruneAll() {
    return this.prune.pruneAll();
  }
}
