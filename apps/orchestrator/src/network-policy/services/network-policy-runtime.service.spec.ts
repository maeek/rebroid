import { describe, it, expect, vi } from 'vitest';
import {
  missingDeviceRuntime,
  type DeviceRuntimeObservation,
  type DeviceRuntimeObservationPort,
} from '../../device-runtime/contracts/device-runtime-observation.port';
import type { NetworkPolicyTarget } from '../contracts/network-policy-targets.port';
import { NetworkPolicyRuntimeService } from './network-policy-runtime.service';

describe('NetworkPolicyRuntimeService', () => {
  const app = {
    id: 'app-1',
    containerId: 'runtime-1',
    networkName: 'app-net',
  } as NetworkPolicyTarget;
  const live: DeviceRuntimeObservation = {
    ...missingDeviceRuntime,
    exists: true,
    identityVerified: true,
    running: true,
    phase: 'running',
    status: 'running',
    address: '172.20.0.2',
  };
  const serviceObserving = (observation: DeviceRuntimeObservation) =>
    new NetworkPolicyRuntimeService({
      observe: vi.fn().mockResolvedValue(observation),
    } as DeviceRuntimeObservationPort);

  it('returns the address of the owned runtime', async () => {
    await expect(serviceObserving(live).getContainerIp(app)).resolves.toBe(
      '172.20.0.2',
    );
  });

  it("looks for a container of the machine's own kind", async () => {
    const observe = vi.fn().mockResolvedValue(live);
    const service = new NetworkPolicyRuntimeService({ observe });
    const workspace = { ...app, machineKind: 'container-workspace' };
    const ref = {
      applicationId: 'app-1',
      runtimeId: 'runtime-1',
      networkName: 'app-net',
      kind: 'container-workspace',
    };

    await service.getContainerIp(workspace);
    await service.observeStartupRuntime({
      ...workspace,
      containerId: 'runtime-1',
    });

    expect(observe.mock.calls).toEqual([[ref], [ref]]);
  });

  it('says when the runtime container is gone', async () => {
    await expect(
      serviceObserving(missingDeviceRuntime).getContainerIp(app),
    ).rejects.toThrow('The runtime container no longer exists.');
  });

  it('refuses a container this device does not own', async () => {
    await expect(
      serviceObserving({ ...live, identityVerified: false }).getContainerIp(
        app,
      ),
    ).rejects.toThrow('Managed container identity validation failed.');
  });
});
