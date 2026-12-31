import { Controller, Get, Inject, Param } from '@nestjs/common';
import {
  type DockerEngine,
  type DockerHost,
} from '@rebroid/core/contracts/docker';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { DockerHostIdPipe } from './docker-host-id';

@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts')
export class DockerHostsController {
  constructor(@Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort) {}

  /**
   * List the hosts with a container engine, Rebroid's own first. One that is
   * away is listed too.
   */
  @Get()
  listHosts(): Promise<DockerHost[]> {
    return this.hosts.list();
  }

  @Get(':hostId/engine')
  readEngine(
    @Param('hostId', DockerHostIdPipe) hostId: string,
  ): Promise<DockerEngine> {
    return this.hosts.engine(hostId);
  }
}
