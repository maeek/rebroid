import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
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
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/networks')
export class DockerMaintenanceNetworksController {
  constructor(private readonly hosts: DockerHostResourcesService) {}

  @Get()
  @ApiOperation({ summary: 'List Docker networks visible to the platform.' })
  @ApiOkResponse({ standardSchema: z.array(dockerNetworkSchema) })
  listNetworks(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerNetwork[]> {
    return this.networksOf(hostId).list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read Docker network details and relationships.' })
  @ApiOkResponse({ standardSchema: dockerNetworkDetailsSchema })
  getNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    return this.networksOf(hostId).get(id);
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
      this.networksOf(hostId).connect(id, containerId, connection),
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
    return this.networksOf(hostId).detach(id, containerId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a Docker network by id.' })
  @ApiOkResponse({ standardSchema: dockerRemovalSchema })
  removeNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ): Promise<DockerRemoval> {
    return this.networksOf(hostId).remove(id);
  }

  private networksOf(hostId: string) {
    return this.hosts.of(hostId).networks;
  }
}
