import { it, expect, vi } from 'vitest';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import type { AndroidAutomationTarget } from '../../contracts/android-apps-automation.port';
import {
  missingDeviceRuntime,
  type DeviceRuntimeObservation,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import {
  AndroidAppsRuntimeOperationGate,
  AndroidRuntimeNotRunningError,
} from './android-apps-runtime-operation-gate.service';

const firstStart = '2026-11-12T10:00:00.000000001Z';
const secondStart = '2026-11-12T10:00:00.000000002Z';

const target: AndroidAutomationTarget = {
  id: 'app',
  ownerUserId: 'owner',
  status: AndroidApplicationStatus.Running,
  statusMessage: null,
  profileMode: ApplicationProfileMode.Persistent,
  profileName: 'default',
  containerId: 'container',
  containerStartedAt: firstStart,
  containerName: 'device',
  networkName: 'device-network',
  adbPort: 5555,
  lastStartedAt: new Date(100),
  networkPolicyEnabled: true,
  networkPolicyAllowCidrs: '[]',
  networkPolicyAllowInternet: false,
};

const observeRuntime = (
  startedAt = firstStart,
  overrides: Partial<DeviceRuntimeObservation> = {},
): DeviceRuntimeObservation => ({
  ...missingDeviceRuntime,
  exists: true,
  identityVerified: true,
  running: true,
  phase: 'running',
  status: 'running',
  startedAt,
  address: '172.20.0.2',
  ...overrides,
});

it('rejects the next command after Docker restarts the same container with unchanged stored state', async () => {
  const observe = vi
    .fn()
    .mockResolvedValueOnce(observeRuntime())
    .mockResolvedValueOnce(observeRuntime(secondStart));
  const gate = new AndroidAppsRuntimeOperationGate(
    { getStored: async () => target } as never,
    { observe } as never,
  );
  const bound = await gate.capture(target, new AbortController().signal);
  const tap = vi.fn();

  await expect(gate.run(bound, undefined, tap)).rejects.toThrow(
    'The Android runtime changed during this workflow run.',
  );
  expect(tap).not.toHaveBeenCalled();
});

it('reports a missing or foreign runtime as not running', async () => {
  const observe = vi
    .fn()
    .mockResolvedValueOnce(missingDeviceRuntime)
    .mockResolvedValueOnce(
      observeRuntime(firstStart, { identityVerified: false }),
    );
  const gate = new AndroidAppsRuntimeOperationGate(
    { getStored: async () => target } as never,
    { observe } as never,
  );
  const tap = vi.fn();

  await expect(gate.run(target, undefined, tap)).rejects.toBeInstanceOf(
    AndroidRuntimeNotRunningError,
  );
  await expect(gate.run(target, undefined, tap)).rejects.toBeInstanceOf(
    AndroidRuntimeNotRunningError,
  );
  expect(tap).not.toHaveBeenCalled();
  expect(observe).toHaveBeenCalledWith(
    {
      applicationId: target.id,
      runtimeId: target.containerId,
      networkName: target.networkName,
    },
    undefined,
  );
});
