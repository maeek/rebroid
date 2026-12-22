import { Module } from '@nestjs/common';
import { WORKFLOW_TARGETS } from './contracts/workflow-targets.port';
import { WorkflowTargets } from './workflow-targets';

/** Import this from a module whose machines workflows can run on. */
@Module({
  providers: [{ provide: WORKFLOW_TARGETS, useClass: WorkflowTargets }],
  exports: [WORKFLOW_TARGETS],
})
export class WorkflowTargetsModule {}
