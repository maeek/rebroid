import { Controller, Get, Inject } from '@nestjs/common';
import { type WorkflowContainer } from '@rebroid/core/contracts/docker';
import {
  DOCKER_WORKLOAD_CONTAINERS,
  type DockerWorkloadContainersPort,
} from '../../docker/contracts/docker-workload-containers.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { containerRefusal } from './container-failure';

@RequiresFeature('feature.docker')
@Controller('platform/docker/workflow-containers')
export class WorkflowContainersController {
  constructor(
    @Inject(DOCKER_WORKLOAD_CONTAINERS)
    private readonly containers: DockerWorkloadContainersPort,
  ) {}

  @Get()
  list(): Promise<WorkflowContainer[]> {
    return this.containers.list().catch((error: unknown) => {
      throw containerRefusal(error);
    });
  }
}
