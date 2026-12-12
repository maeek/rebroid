import { AutomationTargetApplicationService } from './automation-target-application.service';
import { shortcutRuntimeKey } from '../runner/shortcut-runtime-key';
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
  const captureAutomationTarget = jest.fn().mockResolvedValue(target);
  const service = new AutomationTargetApplicationService({
    get: jest.fn().mockResolvedValue(target),
    captureAutomationTarget,
  } as never);
  const expected = shortcutRuntimeKey(target);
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
