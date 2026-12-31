import { it, expect, vi } from 'vitest';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { needsOf } from '../testing/command-registry';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { managedRuntimeKey } from '../../android-apps/workflows/managed-runtime-key';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import { AndroidApplicationStatus } from '../../android-apps/contracts/android-application-status';

it('rejects a restarted Docker container for the same app, container ID and profile', async () => {
  const target = {
    id: 'app',
    ownerUserId: 'owner',
    status: AndroidApplicationStatus.Running,
    statusMessage: null,
    profileMode: ApplicationProfileMode.Persistent,
    profileName: 'shop',
    containerId: 'container',
    containerName: 'shop',
    networkName: 'shop',
    adbPort: 5555,
    lastStartedAt: null,
    containerStartedAt: '2026-12-01T10:00:00Z',
    networkPolicyEnabled: false,
    networkPolicyAllowCidrs: '[]',
    networkPolicyAllowInternet: false,
  };
  const captureAutomationTarget = vi.fn().mockResolvedValue(target);
  const service = new AutomationTargetApplicationService(
    androidWorkflowTargets({
      get: vi.fn().mockResolvedValue(target),
      captureAutomationTarget,
    }),
  );
  const expected = managedRuntimeKey(target);
  await expect(
    service.assertShortcutRuntime('owner', 'app', expected),
  ).resolves.toBeUndefined();
  captureAutomationTarget.mockResolvedValue({
    ...target,
    containerStartedAt: '2026-12-01T10:01:00Z',
  });
  await expect(
    service.assertShortcutRuntime('owner', 'app', expected),
  ).rejects.toThrow('runtime changed');
  await expect(
    service.assertShortcutRuntime('another owner', 'app', expected),
  ).rejects.toThrow('not found');
  expect(captureAutomationTarget).toHaveBeenCalledTimes(2);
});

it('tells the engine what a connected phone needs of a run', async () => {
  const phone = {
    id: 'phone',
    kind: 'external',
    ownerUserId: 'owner',
    attachmentId: null,
    unattendedConnect: true,
  };
  const service = new AutomationTargetApplicationService(
    androidWorkflowTargets({ getAutomationDevice: async () => phone }),
  );
  const device = await service.assertOwnerAccess('owner', 'phone');
  expect(device).toMatchObject({
    offer: 'external-device',
    feature: 'feature.external-devices',
    attachment: { id: null, connectsForRuns: true },
  });
  const refusal = (profileName?: string, uses = 'screen.tap') =>
    device.refusalOf?.({
      needsOf,
      target: { kind: 'device', id: 'phone', profileName },
      definition: readStoredAutomationDefinition(
        storedDefinitionJson({
          spec: {
            inputs: [{ key: 'machine', type: 'android', required: true }],
            steps: [{ id: 'step', uses, with: {} }],
          },
        }),
      ),
    });
  expect(refusal()).toBeUndefined();
  expect(refusal('work')).toMatch('do not accept startup or profile options');
  expect(refusal(undefined, 'files.push')).toMatch('does not support');
  await expect(service.assertOwnerAccess('other', 'phone')).rejects.toThrow(
    'not found',
  );
});
