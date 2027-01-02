import { Controller, Get, Inject, Logger } from '@nestjs/common';
import type { WorkflowContainers } from '@rebroid/core/contracts/docker';
import { getErrorMessage } from '../../common/error-message';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import {
  DOCKER_WORKLOAD_CONTAINERS,
  type WorkloadContainerHostsPort,
} from '../../docker/contracts/docker-workload-containers.port';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { containerRefusal } from './container-failure';

@RequiresFeature('feature.docker')
@Controller('platform/docker/workflow-containers')
export class WorkflowContainersController {
  private readonly logger = new Logger(WorkflowContainersController.name);

  constructor(
    @Inject(DOCKER_WORKLOAD_CONTAINERS)
    private readonly containers: WorkloadContainerHostsPort,
  ) {}

  @Get()
  async list(): Promise<WorkflowContainers> {
    const { containers, failure } = await this.containers.list();
    if (failure === null) return { containers, failure: null };
    this.logger.warn(
      `Could not list the containers of this host: ${getErrorMessage(failure)}`,
    );
    return {
      containers,
      failure: publicFailureMessage(containerRefusal(failure)),
    };
  }
}
