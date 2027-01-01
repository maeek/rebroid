import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import {
  connectNetworkContainerSchema,
  type ConnectNetworkContainer,
  type DockerNetwork,
  type DockerNetworkConnect,
  type DockerNetworkDetach,
  type DockerRemoval,
} from '@rebroid/core/contracts/docker';
import { explainedChange } from '../../../docker/contracts/docker-hosts.port';
import { ByApiToken } from '../../../common/by-api-token.decorator';
import { DockerHostIdPipe } from '../../hosts/docker-host-id';
import { DockerHostResourcesService } from '../../hosts/docker-host-resources.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts/:hostId/networks')
export class DockerMaintenanceNetworksController {
  constructor(private readonly hosts: DockerHostResourcesService) {}

  @Get()
  listNetworks(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerNetwork[]> {
    return this.networksOf(hostId).list();
  }

  @Get(':id')
  getNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
  ) {
    return this.networksOf(hostId).get(id);
  }

  /**
   * Connect a container to a Docker network, with fixed addresses or other
   * names if wanted. Refuses networks that Rebroid manages, its own services
   * and the containers of its machines.
   */
  @Post(':id/containers')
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
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerNetworkConnect> {
    const connection = {
      ipv4Address: ipv4Address ?? null,
      ipv6Address: ipv6Address ?? null,
      aliases,
    };
    return explainedChange(
      this.changesOf(hostId, byApiToken).connect(id, containerId, connection),
    );
  }

  /**
   * Detach a container from a Docker network. Refuses Rebroid's device and
   * egress networks and its own services.
   */
  @Delete(':id/containers/:containerId')
  detachContainer(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @Param('containerId') containerId: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerNetworkDetach> {
    return this.changesOf(hostId, byApiToken).detach(id, containerId);
  }

  @Delete(':id')
  removeNetwork(
    @Param('hostId', DockerHostIdPipe) hostId: string,
    @Param('id') id: string,
    @ByApiToken() byApiToken: boolean,
  ): Promise<DockerRemoval> {
    return this.changesOf(hostId, byApiToken).remove(id);
  }

  private networksOf(hostId: string) {
    return this.hosts.of(hostId).networks;
  }

  private changesOf(hostId: string, byApiToken: boolean) {
    return this.hosts.changes(hostId, byApiToken).networks;
  }
}
