import { describe, it, expect, vi } from 'vitest';
import { needsOf } from '../../automations/testing/command-registry';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AndroidApplicationStatus } from '../contracts/android-application-status';
import { ApplicationProfileMode } from '../contracts/application-profile-mode';
import type {
  DeviceTarget,
  TargetPreparationPhase,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { AndroidDevicesInRuns } from './android-devices-in-runs';
import { androidWorkflowTargets } from '../testing/android-workflow-targets';

const definition = { spec: { steps: [] } } as unknown as AutomationDefinition;

const managed = {
  id: 'device-1',
  name: 'Pixel',
  ownerUserId: 'owner',
  status: AndroidApplicationStatus.Running,
  profileMode: ApplicationProfileMode.Persistent,
  profileName: null,
};

const external = {
  id: 'phone-1',
  kind: 'external',
  ownerUserId: 'owner',
  attachmentId: 'attachment-1',
};

const createWorld = (apps: object) => {
  const phases: TargetPreparationPhase[] = [];
  const authorize = vi.fn().mockResolvedValue({ canUseInternet: true });
  const inRuns = new AndroidDevicesInRuns({
    noteUse: async () => undefined,
  } as never);
  const provider = androidWorkflowTargets(
    {
      captureAutomationTarget: (app: object) =>
        Promise.resolve({ ...app, containerStartedAt: '2026-12-22T10:00:00Z' }),
      ...apps,
    },
    undefined,
    undefined,
    inRuns,
  ).providerOf('device');
  const prepare = (target: Omit<DeviceTarget, 'kind'>) =>
    provider.prepare({
      workflowName: 'Workflow',
      runId: 'run-1',
      ownerUserId: 'owner',
      target: { kind: 'device', ...target },
      definition,
      needsOf,
      authorization: {
        authorize,
        assertWebhookGrant: () => Promise.resolve(),
        revocable: false,
      },
      signal: new AbortController().signal,
      admitWork: (operation) => operation(),
      onPhase: (phase) => {
        phases.push(phase);
        return Promise.resolve();
      },
    });
  return { prepare, authorize, phases, inRuns };
};

describe('AndroidWorkflowTargetProvider', () => {
  it('authorizes a managed device again with its profile and the command', async () => {
    const { prepare, authorize } = createWorld({
      get: () => Promise.resolve(managed),
    });
    const target = await prepare({ id: 'device-1', profileName: 'default' });
    authorize.mockClear();
    const { signal } = new AbortController();

    await target.reauthorize?.(signal, 'android.pullFile');

    expect(authorize).toHaveBeenCalledWith(
      {
        operation: 'attach',
        command: 'android.pullFile',
        profileMode: undefined,
        profileName: 'default',
      },
      signal,
    );
    authorize.mockRejectedValueOnce(new Error('Revoked.'));
    await expect(target.reauthorize?.(signal)).rejects.toThrow('Revoked.');
  });

  it('takes broad access to the internet from a running workflow whose owner lost it', async () => {
    const automationAdapters = vi.fn(() => ({}));
    const { prepare, authorize } = createWorld({
      get: () => Promise.resolve(managed),
      automationAdapters,
    });
    const target = await prepare({ id: 'device-1' });
    target.adapters(target.grant);
    expect(automationAdapters).toHaveBeenLastCalledWith(true);

    authorize.mockResolvedValueOnce({ canUseInternet: false });
    await target.reauthorize?.();
    target.adapters(target.grant);
    expect(automationAdapters).toHaveBeenLastCalledWith(false);
  });

  it('confirms an external device by authorizing the run and checking its attachment again', async () => {
    const withAutomationTarget = vi.fn().mockResolvedValue(undefined);
    const { prepare, authorize } = createWorld({
      getAutomationDevice: () => Promise.resolve(external),
      withAutomationTarget,
    });
    const target = await prepare({
      id: 'phone-1',
      external: true,
      attachmentId: 'attachment-1',
    });
    expect(target.binding).toEqual({
      targetProfileMode: null,
      targetProfileName: null,
    });
    expect(target.runtimeKey).toBeUndefined();
    authorize.mockRejectedValueOnce(new Error('Revoked.'));
    const { signal } = new AbortController();

    await expect(target.confirm?.(signal)).rejects.toThrow('Revoked.');
    expect(withAutomationTarget).not.toHaveBeenCalled();

    await target.confirm?.(signal);
    expect(withAutomationTarget).toHaveBeenCalledTimes(1);
  });
});
