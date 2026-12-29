import { Module } from '@nestjs/common';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { WorkflowTargetsModule } from '../../workflow-targets/workflow-targets.module';
import { ContainerActivityService } from './container-activity.service';
import { ContainerWorkflowTargetProvider } from './container-workflow-target.provider';
import { WorkflowContainersController } from './workflow-containers.controller';

/** Lets workflows run on containers. The provider registers itself. */
@Module({
  imports: [DockerModule, FeatureFlagsModule, WorkflowTargetsModule],
  controllers: [WorkflowContainersController],
  providers: [ContainerWorkflowTargetProvider, ContainerActivityService],
  exports: [ContainerActivityService],
})
export class DockerMaintenanceWorkflowsModule {}
