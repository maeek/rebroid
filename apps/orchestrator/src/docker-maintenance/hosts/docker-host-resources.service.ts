import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_ORDINARY_RESOURCES,
  type DockerOrdinaryResourcesPort,
} from '../../docker/contracts/docker-ordinary-resources.port';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../docker/contracts/docker-volume-sizes.port';
import { agentDockerHost } from './agent-docker-host';
import {
  changesByApiToken,
  type DockerHostChanges,
} from './docker-host-changes';
import { isLocalHost } from './docker-host-id';
import type { DockerHostResources } from './docker-host-resources';
import { OwnDockerHostService } from './own-docker-host.service';

/** The Docker resources of any host. This is the one place that asks which kind of host it is. */
@Injectable()
export class DockerHostResourcesService {
  constructor(
    private readonly own: OwnDockerHostService,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(DOCKER_ORDINARY_RESOURCES)
    private readonly ordinary: DockerOrdinaryResourcesPort,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly sizes: DockerVolumeSizesPort,
  ) {}

  /** Its calls fail for a host that is unknown or not connected. */
  of(hostId: string): DockerHostResources {
    return isLocalHost(hostId)
      ? this.own
      : agentDockerHost(this.hosts, hostId, this.sizes.of(hostId));
  }

  /** What a request can change on a host. An API token never changes what is Rebroid's. */
  changes(hostId: string, byApiToken: boolean): DockerHostChanges {
    const host = this.of(hostId);
    return byApiToken ? changesByApiToken(host, this.ordinary, hostId) : host;
  }
}
