import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  connectNetworkContainerSchema,
  dockerNetworkConnectSchema,
  dockerNetworkDetachSchema,
  dockerNetworkDetailsSchema,
  dockerNetworkSchema,
  dockerRemovalSchema,
  type ConnectNetworkContainer,
  type DockerNetwork,
  type DockerNetworkConnect,
  type DockerNetworkDetach,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_NETWORKS,
  type DockerPlatformNetworksPort,
} from '../../../docker/contracts/docker-platform-networks.port';
import { DockerHostIdPipe, isLocalHost } from '../../hosts/docker-host-id';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/networks')
export class DockerMaintenanceNetworksController {
  constructor(
    @Inject(DOCKER_PLATFORM_NETWORKS)
    private readonly networks: DockerPlatformNetworksPort,
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
    private readonly remoteQueries: RemoteDockerQueryService,
    private readonly remoteCommands: RemoteDockerCommandService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Docker networks visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerNetworkSchema) })
  listNetworks(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerNetwork[]> {
    if (!isLocalHost(hostId)) return this.remoteQueries.listNetworks(hostId);
    return this.networks.listPlatformNetworks();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker network details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerNetworkDetailsSchema })
  async getNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    if (!isLocalHost(hostId)) return this.remoteQueries.getNetwork(hostId, id);
    const details = await this.networks.getPlatformNetworkDetails(id);
    return {
      ...details,
      relatedContainers: await this.access.markOwnServices(
        details.relatedContainers,
      ),
    };
  }

  @Post(':id/containers')
  @ApiOperation({
    summary:
      'Connect a container to a Docker network, with fixed addresses or other names if wanted. Refuses networks that Rebroid manages, its own services and the containers of its machines.',
  })
  @ApiCreatedResponse({ standardSchema: dockerNetworkConnectSchema })
  connectContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Body({ schema: connectNetworkContainerSchema })
    {
      containerId,
      ipv4Address,
      ipv6Address,
      aliases = [],
    }: ConnectNetworkContainer,
  ): Promise<DockerNetworkConnect> {
    const connection = {
      ipv4Address: ipv4Address ?? null,
      ipv6Address: ipv6Address ?? null,
      aliases,
    };
    return explainedChange(
      isLocalHost(hostId)
        ? this.networks.connectPlatformNetworkContainer(
            id,
            containerId,
            connection,
          )
        : this.remoteCommands.connectContainer(
            hostId,
            id,
            containerId,
            connection,
          ),
    );
  }

  @Delete(':id/containers/:containerId')
  @ApiOperation({
    summary:
      "Detach a container from a Docker network. Refuses Rebroid's device and egress networks and its own services.",
  })
  @ApiOkResponse({ standardSchema: dockerNetworkDetachSchema })
  detachContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Param('containerId') containerId: string,
  ): Promise<DockerNetworkDetach> {
    if (!isLocalHost(hostId))
      return this.remoteCommands.detachContainer(hostId, id, containerId);
    return this.networks.detachPlatformNetworkContainer(id, containerId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker network by id.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerRemoval> {
    if (!isLocalHost(hostId))
      return this.remoteCommands.removeNetwork(hostId, id);
    return this.networks.removePlatformNetwork(id);
  }
}
