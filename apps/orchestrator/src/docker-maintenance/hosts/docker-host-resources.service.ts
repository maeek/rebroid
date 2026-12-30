import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { agentDockerHost } from './agent-docker-host';
import { isLocalHost } from './docker-host-id';
import type { DockerHostResources } from './docker-host-resources';
import { OwnDockerHostService } from './own-docker-host.service';

/** The Docker resources of any host. This is the one place that asks which kind of host it is. */
@Injectable()
export class DockerHostResourcesService {
  constructor(
    private readonly own: OwnDockerHostService,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {}

  /** Its calls fail for a host that is unknown or not connected. */
  of(hostId: string): DockerHostResources {
    return isLocalHost(hostId) ? this.own : agentDockerHost(this.hosts, hostId);
  }
}
