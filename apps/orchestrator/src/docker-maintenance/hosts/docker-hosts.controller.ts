import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dockerHostSchema,
  type DockerHost,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/hosts')
export class DockerHostsController {
  constructor(@Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort) {}

  @Get()
  @ApiOperation({
    summary:
      "List the hosts with a container engine, Rebroid's own first. One that is away is listed too.",
  })
  @ApiOkResponse({ standardSchema: z.array(dockerHostSchema) })
  listHosts(): Promise<DockerHost[]> {
    return this.hosts.list();
  }
}
