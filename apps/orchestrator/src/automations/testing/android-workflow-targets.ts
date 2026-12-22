import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkflowTargets } from '../../workflow-targets/workflow-targets';
import { AndroidWorkflowTargetProvider } from '../runner/android-workflow-target.provider';
import { AutomationRunnerTargetService } from '../runner/automation-runner-target.service';

/** The registry with Android's real provider over a fake device port. */
export const androidWorkflowTargets = (
  apps: object = {},
  features: Pick<FeatureFlagsService, 'assertEnabled'> = {
    assertEnabled: () => undefined,
  },
) => {
  const targets = new WorkflowTargets();
  new AndroidWorkflowTargetProvider(
    targets,
    apps as never,
    new AutomationRunnerTargetService(apps as never, features as never),
    features as never,
  );
  return targets;
};
