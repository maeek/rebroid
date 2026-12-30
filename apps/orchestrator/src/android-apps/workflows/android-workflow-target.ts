import type {
  AndroidAppsAutomationPort,
  AndroidAutomationApplication,
} from '../contracts/android-apps-automation.port';
import type {
  PreparedTarget,
  TargetAdapters,
  TargetBinding,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  connectedDeviceAdapters,
  managedDeviceAdapters,
} from './android-adapters';
import type { PreparedAutomationTarget } from './android-target-preparation.service';
import { managedRuntimeKey } from './managed-runtime-key';

export const deviceConditionValues = (app: AndroidAutomationApplication) => ({
  targetDeviceId: app.id,
  target: { id: app.id, name: app.name, kind: 'device' },
  device:
    app.kind === 'external'
      ? { id: app.id, status: undefined, kind: 'external' }
      : { ...app, kind: 'managed' },
});

/** A prepared Android device as the engine sees it. */
export function androidWorkflowTarget(
  apps: Pick<
    AndroidAppsAutomationPort,
    'automationAdapters' | 'connectedDeviceAdapters' | 'withAutomationTarget'
  >,
  { target, authorizeTarget, release, ...grant }: PreparedAutomationTarget,
  admittedAttachmentId?: string | null,
): PreparedTarget {
  // The device as the last operation found it.
  let app: AndroidAutomationApplication = target;
  // The account can lose broad access to the internet during the run.
  let keepsInternet = true;
  const adapters = ({ canUseInternet }: TargetGrant) =>
    app.kind === 'external'
      ? connectedDeviceAdapters(app, apps.connectedDeviceAdapters())
      : managedDeviceAdapters(
          app,
          apps.automationAdapters(canUseInternet && keepsInternet),
        );
  const use = <T>(
    currentGrant: TargetGrant,
    signal: AbortSignal | undefined,
    operation: (can: TargetAdapters) => Promise<T>,
  ) =>
    apps.withAutomationTarget(target, signal, (current) => {
      app = current;
      return operation(adapters(currentGrant));
    });
  const common = {
    grant,
    conditionValues: () => deviceConditionValues(app),
    adapters,
    use,
    reauthorize: async (signal?: AbortSignal, command?: string) => {
      const current = await authorizeTarget(signal, command);
      keepsInternet = current.canUseInternet;
    },
    ...(release && { release }),
  };
  if (target.kind !== 'external') {
    return {
      ...common,
      binding: {
        targetProfileMode: target.profileMode,
        targetProfileName: target.profileName || 'default',
      },
      runtimeKey: managedRuntimeKey(target),
    };
  }
  const binding: TargetBinding = {
    targetProfileMode: null,
    targetProfileName: null,
    ...(target.attachmentId !== admittedAttachmentId && {
      targetAttachmentId: target.attachmentId,
    }),
  };
  return { ...common, binding };
}
