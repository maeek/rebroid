import { needsOf } from '../../automations/testing/command-registry';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AndroidApplicationStatus } from '../contracts/android-application-status';
import { ApplicationProfileMode } from '../contracts/application-profile-mode';
import type {
  DeviceTarget,
  TargetPreparationPhase,
} from '../../workflow-targets/contracts/workflow-targets.port';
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
  const authorize = jest.fn().mockResolvedValue({ canUseInternet: true });
  const provider = androidWorkflowTargets({
    captureAutomationTarget: (app: object) =>
      Promise.resolve({ ...app, containerStartedAt: '2026-12-22T10:00:00Z' }),
    ...apps,
  }).providerOf('device');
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
  return { prepare, authorize, phases };
};

describe('AndroidWorkflowTargetProvider', () => {
  it('finds a device for its owner only', async () => {
    const provider = androidWorkflowTargets({
      getAutomationDevice: () => Promise.resolve(external),
    }).providerOf('device');
    const target = { kind: 'device', id: 'phone-1' } as const;
    await expect(provider.find!(target, 'owner')).resolves.toMatchObject({
      offer: 'external-device',
    });
    await expect(provider.find!(target, 'somebody')).rejects.toThrow(
      'Device "phone-1" was not found.',
    );
  });

  it('describes each phase of starting a managed device', async () => {
    const stopped = { ...managed, status: AndroidApplicationStatus.Stopped };
    const { prepare, phases } = createWorld({
      get: jest
        .fn()
        .mockResolvedValueOnce(stopped)
        .mockResolvedValueOnce(stopped)
        .mockResolvedValue(managed),
      start: jest.fn(),
    });

    const target = await prepare({ id: 'device-1', startIfNeeded: true });

    const data = {
      profileMode: ApplicationProfileMode.Persistent,
      profileName: 'default',
    };
    expect(phases).toEqual([
      { phase: 'checking-target', message: 'Checking the app and profile.' },
      {
        phase: 'starting-app',
        message: 'Starting the app with the selected profile.',
        data,
      },
      {
        phase: 'waiting-for-android',
        message: 'Waiting for Android to be ready.',
        data,
      },
    ]);
    expect(target.binding).toEqual({
      targetProfileMode: ApplicationProfileMode.Persistent,
      targetProfileName: 'default',
    });
    expect(target.runtimeKey).toMatch(/^[0-9a-f]{64}$/);
    // A managed device is authorized for the run, not for each command.
    expect(target.reauthorize).toBeUndefined();
    expect(target.confirm).toBeUndefined();
  });

  it('gives conditions and commands the device as the last command found it', async () => {
    const tap = jest.fn();
    const { prepare } = createWorld({
      get: () => Promise.resolve(managed),
      automationAdapters: () => ({ adb: { tap } }),
      withAutomationTarget: (
        target: object,
        _signal: unknown,
        operation: (app: object) => Promise<unknown>,
      ) => operation({ ...target, networkPolicyEnabled: true }),
    });
    const target = await prepare({ id: 'device-1' });
    expect(target.conditionValues().device).not.toHaveProperty(
      'networkPolicyEnabled',
    );

    await target.use(target.grant, undefined, () => Promise.resolve());

    const seen = expect.objectContaining({ networkPolicyEnabled: true });
    expect(target.conditionValues()).toEqual({
      targetDeviceId: 'device-1',
      target: { id: 'device-1', name: 'Pixel', kind: 'device' },
      device: seen,
    });
    await target.adapters(target.grant).pointer?.tap(1, 2);
    expect(tap).toHaveBeenCalledWith(seen, 1, 2, undefined);
  });

  it('confirms an external device by authorizing the run and checking its attachment again', async () => {
    const withAutomationTarget = jest.fn().mockResolvedValue(undefined);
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
