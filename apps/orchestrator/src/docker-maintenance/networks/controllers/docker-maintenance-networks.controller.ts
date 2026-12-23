import { Inject, Controller, Delete, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerNetworkDetachSchema,
  dockerNetworkDetailsSchema,
  dockerNetworkSchema,
  dockerRemovalSchema,
  type DockerNetwork,
  type DockerNetworkDetach,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_PLATFORM_NETWORKS,
  type DockerPlatformNetworksPort,
} from '../../../docker/contracts/docker-platform-networks.port';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/networks')
export class DockerMaintenanceNetworksController {
  constructor(
    @Inject(DOCKER_PLATFORM_NETWORKS)
    private readonly networks: DockerPlatformNetworksPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker networks visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerNetworkSchema) })
  listNetworks(): Promise<DockerNetwork[]> {
    return this.networks.listPlatformNetworks();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker network details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerNetworkDetailsSchema })
  getNetwork(@Param('id') id: string) {
    return this.networks.getPlatformNetworkDetails(id);
  }

  @Delete(':id/containers/:containerId')
  @ApiOperation({
    summary:
      "Detach a container from a Docker network. Refuses Rebroid's device and egress networks and its own services.",
  })
  @ApiOkResponse({ standardSchema: dockerNetworkDetachSchema })
  detachContainer(
    @Param('id') id: string,
    @Param('containerId') containerId: string,
  ): Promise<DockerNetworkDetach> {
    return this.networks.detachPlatformNetworkContainer(id, containerId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker network by id.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeNetwork(@Param('id') id: string): Promise<DockerRemoval> {
    return this.networks.removePlatformNetwork(id);
  }
}
