import { ConflictException } from '@nestjs/common';
import { externalAutomationCapability } from '@rebroid/core/automation/device-capabilities';
import type {
  AndroidAppsAutomationPort,
  AndroidAutomationApplication,
} from '../../android-apps/contracts/android-apps-automation.port';
import type {
  PreparedTarget,
  TargetAdapters,
  TargetBinding,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { PreparedAutomationTarget } from './automation-runner-target.service';
import { shortcutRuntimeKey } from './shortcut-runtime-key';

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
    'automationAdapters' | 'withAutomationTarget'
  >,
  { target, authorizeTarget, release, ...grant }: PreparedAutomationTarget,
  admittedAttachmentId?: string | null,
): PreparedTarget {
  // The device as the last operation found it.
  let app: AndroidAutomationApplication = target;
  const adapters = ({ canUseInternet }: TargetGrant) => ({
    android: { ...apps.automationAdapters(canUseInternet, target), app },
  });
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
    ...(release && { release }),
  };
  if (target.kind !== 'external') {
    return {
      ...common,
      binding: {
        targetProfileMode: target.profileMode,
        targetProfileName: target.profileName || 'default',
      },
      runtimeKey: shortcutRuntimeKey(target),
    };
  }
  const binding: TargetBinding = {
    targetProfileMode: null,
    targetProfileName: null,
    ...(target.attachmentId !== admittedAttachmentId && {
      targetAttachmentId: target.attachmentId,
    }),
  };
  return {
    ...common,
    binding,
    reauthorize: authorizeTarget,
    assertSupports: (command) => {
      if (!externalAutomationCapability(command))
        throw new ConflictException(
          `Command "${command}" requires a managed device.`,
        );
    },
    holdsDuring: (command) => command === 'android.wait',
  };
}
