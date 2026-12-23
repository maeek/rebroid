import { Controller, Get, Inject } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import {
  DOCKER_WORKLOAD_CONTAINERS,
  type DockerWorkloadContainersPort,
  type WorkloadContainerListing,
  type WorkloadContainerState,
} from '../../docker/contracts/docker-workload-containers.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { containerRefusal } from './container-failure';

const states = [
  'running',
  'off',
  'paused',
  'restarting',
  'other',
] as const satisfies readonly WorkloadContainerState[];

class WorkflowContainerDto implements WorkloadContainerListing {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  image!: string;

  @ApiProperty({ enum: states })
  state!: WorkloadContainerState;

  @ApiProperty({ type: String, nullable: true })
  composeProject!: string | null;
}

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
  @ApiOkResponse({ type: [WorkflowContainerDto] })
  list(): Promise<WorkflowContainerDto[]> {
    return this.containers.list().catch((error: unknown) => {
      throw containerRefusal(error);
    });
  }
}
