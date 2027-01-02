import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ExternalAndroidDevicesService } from '../external/devices/external-android-devices.service';
import { WorkflowTargets } from '../../workflow-targets/workflow-targets';
import type { AndroidAppsAutomationPort } from '../contracts/android-apps-automation.port';
import { AndroidConfiguredDisplay } from '../workflows/android-configured-display';
import { AndroidDevicesInRuns } from '../workflows/android-devices-in-runs';
import { AndroidWorkflowTargetProvider } from '../workflows/android-workflow-target.provider';
import { AndroidTargetPreparationService } from '../workflows/android-target-preparation.service';
import { openZones } from '../../zones/testing/open-zones';

/** Specs fake only the methods they need, with devices of a few fields. */
type FakeAndroidApps = Partial<
  Record<keyof AndroidAppsAutomationPort, unknown>
> &
  Partial<
    Pick<AndroidAppsAutomationPort, 'holdDisplaySize' | 'releaseDisplaySize'>
  >;

/** The registry with Android's real provider over a fake device port. */
export const androidWorkflowTargets = (
  apps: FakeAndroidApps = {},
  features: Pick<FeatureFlagsService, 'assertEnabled'> = {
    assertEnabled: () => undefined,
  },
  external: Pick<ExternalAndroidDevicesService, 'readOwnedAttachmentId'> = {
    readOwnedAttachmentId: async () => null,
  },
  inRuns = new AndroidDevicesInRuns({
    noteUse: async () => undefined,
  } as never),
) => {
  const targets = new WorkflowTargets();
  new AndroidWorkflowTargetProvider(
    targets,
    apps as never,
    new AndroidTargetPreparationService(
      apps as never,
      features as never,
      openZones(),
    ),
    features as never,
    external as never,
    inRuns,
    new AndroidConfiguredDisplay({
      holdDisplaySize: apps.holdDisplaySize ?? (async () => undefined),
      releaseDisplaySize: apps.releaseDisplaySize ?? (async () => undefined),
    }),
  );
  return targets;
};
