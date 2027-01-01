import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { WORKFLOW_TARGETS } from './contracts/workflow-targets.port';
import { NoMachineTargetProvider } from './no-machine-target.provider';
import { WorkflowTargets } from './workflow-targets';

/** Import this from a module whose machines workflows can run on. */
@Module({
  imports: [FeatureFlagsModule],
  providers: [
    { provide: WORKFLOW_TARGETS, useClass: WorkflowTargets },
    NoMachineTargetProvider,
  ],
  exports: [WORKFLOW_TARGETS],
})
export class WorkflowTargetsModule {}
