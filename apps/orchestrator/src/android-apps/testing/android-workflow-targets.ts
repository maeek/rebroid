import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ExternalAndroidDevicesService } from '../external/devices/external-android-devices.service';
import { WorkflowTargets } from '../../workflow-targets/workflow-targets';
import { AndroidWorkflowTargetProvider } from '../workflows/android-workflow-target.provider';
import { AndroidTargetPreparationService } from '../workflows/android-target-preparation.service';

/** The registry with Android's real provider over a fake device port. */
export const androidWorkflowTargets = (
  apps: object = {},
  features: Pick<FeatureFlagsService, 'assertEnabled'> = {
    assertEnabled: () => undefined,
  },
  external: Pick<ExternalAndroidDevicesService, 'readOwnedAttachmentId'> = {
    readOwnedAttachmentId: async () => null,
  },
) => {
  const targets = new WorkflowTargets();
  new AndroidWorkflowTargetProvider(
    targets,
    apps as never,
    new AndroidTargetPreparationService(apps as never, features as never),
    features as never,
    external as never,
  );
  return targets;
};
