import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  workflowContainerSchema,
  type WorkflowContainer,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  DOCKER_WORKLOAD_CONTAINERS,
  type DockerWorkloadContainersPort,
} from '../../docker/contracts/docker-workload-containers.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { containerRefusal } from './container-failure';

@ApiTags('platform-docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/workflow-containers')
export class WorkflowContainersController {
  constructor(
    @Inject(DOCKER_WORKLOAD_CONTAINERS)
    private readonly containers: DockerWorkloadContainersPort,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List the containers that workflows can run on.',
    description: 'Containers that belong to Rebroid are left out.',
  })
  @ApiOkResponse({ standardSchema: z.array(workflowContainerSchema) })
  list(): Promise<WorkflowContainer[]> {
    return this.containers.list().catch((error: unknown) => {
      throw containerRefusal(error);
    });
  }
}
