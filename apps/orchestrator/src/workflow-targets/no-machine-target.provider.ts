import { Inject, Injectable } from '@nestjs/common';
import { noMachineHostId } from '@rebroid/core/automation/stored-target';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  assertTargetFeatureOn,
  holdHostedTarget,
} from './contracts/hosted-target';
import {
  WORKFLOW_TARGETS,
  type AdmittedTarget,
  type NoMachineTarget,
  type PrepareTarget,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from './contracts/workflow-targets.port';

/** What a run without a machine holds: its own workflow, so that one of them runs at a time. */
@Injectable()
export class NoMachineTargetProvider implements WorkflowTargetProvider<NoMachineTarget> {
  readonly kind = 'none';
  readonly feature = 'feature.workflows';
  readonly featureOffMessage = 'Workflows are turned off.';
  readonly busyMessage = 'This workflow is already running.';

  constructor(
    @Inject(WORKFLOW_TARGETS) targets: WorkflowTargetsPort,
    private readonly features: FeatureFlagsService,
  ) {
    targets.register(this);
  }

  async admit(): Promise<AdmittedTarget> {
    return { targetKind: this.kind, targetHostId: noMachineHostId };
  }

  prepare(request: PrepareTarget<NoMachineTarget>) {
    return holdHostedTarget(request, {
      phase: {
        phase: 'authorizing',
        message: 'Checking what this account may do.',
      },
      assertHeld: () => assertTargetFeatureOn(this.features, this),
      authorizesEveryStep: true,
      conditionValues: () => ({}),
      open: () => ({}),
    });
  }
}
