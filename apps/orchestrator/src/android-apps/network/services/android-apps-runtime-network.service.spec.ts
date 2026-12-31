import { describe, it, expect, vi, type Mock } from 'vitest';
import type { DockerNetworkRuntimePort } from '../../../docker/contracts/docker-network-runtime.port';
import type { DockerResourceRuntimePort } from '../../../docker/contracts/docker-resource-runtime.port';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import type { DeviceRuntimeLifecyclePort } from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import { AndroidAppsViewerNetworkService } from '../../viewer/services/android-apps-viewer-network.service';
import { AndroidAppsRuntimeNetworkService } from './android-apps-runtime-network.service';

const createService = (
  apply: Mock,
  stopContainer = vi.fn().mockResolvedValue(undefined),
) => {
  const guardStartup = vi
    .fn()
    .mockResolvedValue({ token: 'guard-token', warning: null });
  const releaseStartupGuard = vi.fn().mockResolvedValue(undefined);
  const start = vi.fn().mockResolvedValue(undefined);
  const append = vi.fn().mockResolvedValue(undefined);
  const service = new AndroidAppsRuntimeNetworkService(
    {
      apply,
      guardStartup,
      releaseStartupGuard,
    } as unknown as NetworkPolicyService,
    { append } as unknown as AndroidAppsLogService,
    {
      save: vi.fn().mockResolvedValue(undefined),
      setNetworkPolicyState: vi.fn().mockResolvedValue(undefined),
    } as unknown as AndroidAppsStateWriter,
    {} as AndroidAppsViewerNetworkService,
    { stopContainer } as unknown as DeviceRuntimeLifecyclePort,
    {} as DockerNetworkRuntimePort,
    {} as DockerResourceRuntimePort,
  );
  return {
    service,
    stopContainer,
    guardStartup,
    releaseStartupGuard,
    start,
    append,
  };
};

const app = {
  id: 'app-1',
  containerId: 'container-1',
  networkPolicyEnabled: true,
  egressGatewayId: null,
} as AndroidApplication;

const routedApp = {
  ...app,
  networkPolicyEnabled: false,
  egressGatewayId: 'gateway-nl',
  networkIp: '10.1.0.2',
} as AndroidApplication;

describe('AndroidAppsRuntimeNetworkService', () => {
  it('stops an already running restricted app when reapplying its policy fails', async () => {
    const { service, stopContainer } = createService(
      vi.fn().mockRejectedValue(new Error('Firewall unavailable')),
    );
    await expect(service.reapplyRunningPolicy({ ...app }, 100)).rejects.toThrow(
      'Firewall unavailable',
    );
    expect(stopContainer).toHaveBeenCalledWith('container-1', 10);
  });

  it('does not stop an unrestricted runtime when firewall enforcement is disabled', async () => {
    const { service, stopContainer, start, guardStartup, releaseStartupGuard } =
      createService(
        vi.fn().mockResolvedValue({
          status: 'skipped',
          message: 'Firewall enforcement is disabled.',
        }),
      );
    await expect(
      service.startWithPolicy({ ...app, networkPolicyEnabled: false }, start),
    ).resolves.toMatchObject({ status: 'skipped' });
    expect(guardStartup).not.toHaveBeenCalled();
    expect(releaseStartupGuard).not.toHaveBeenCalled();
    expect(stopContainer).not.toHaveBeenCalled();
  });

  it('keeps a runtime running after post-start policy enforcement succeeds', async () => {
    const { service, stopContainer, start, guardStartup, releaseStartupGuard } =
      createService(
        vi.fn().mockResolvedValue({
          status: 'applied',
          message: 'Policy applied.',
        }),
      );

    await expect(
      service.startWithPolicy({ ...app }, start, { retryAttempts: 1 }),
    ).resolves.toMatchObject({ status: 'applied' });

    expect(guardStartup.mock.invocationCallOrder[0]).toBeLessThan(
      start.mock.invocationCallOrder[0],
    );
    expect(start.mock.invocationCallOrder[0]).toBeLessThan(
      releaseStartupGuard.mock.invocationCallOrder[0],
    );
    expect(stopContainer).not.toHaveBeenCalled();
  });

  it('refuses to start if the startup guard could not be applied', async () => {
    const { service, guardStartup, start } = createService(vi.fn());
    guardStartup.mockRejectedValue(new Error('Firewall unavailable'));
    await expect(service.startWithPolicy({ ...app }, start)).rejects.toThrow(
      'Firewall unavailable',
    );
    expect(start).not.toHaveBeenCalled();
  });

  it('uses a graceful stop after persistent post-start policy failure', async () => {
    const { service, stopContainer, start, guardStartup, releaseStartupGuard } =
      createService(
        vi.fn().mockResolvedValue({
          status: 'skipped',
          message: 'Container network address is not available yet.',
        }),
      );

    await expect(
      service.startWithPolicy({ ...app }, start, { retryAttempts: 1 }),
    ).rejects.toThrow(
      'Outbound policy enforcement failed: Container network address is not available yet.',
    );

    expect(guardStartup).toHaveBeenCalled();
    expect(stopContainer).toHaveBeenCalledWith('container-1', 10);
    expect(stopContainer.mock.invocationCallOrder[0]).toBeLessThan(
      releaseStartupGuard.mock.invocationCallOrder[0],
    );
  });

  it('does not repeat a stale policy write and stays fail-closed', async () => {
    const apply = vi.fn().mockResolvedValue({
      status: 'error',
      message: 'A newer network policy is already enforced for this app.',
      stale: true,
    });
    const { service, stopContainer, start } = createService(apply);

    await expect(
      service.startWithPolicy({ ...app }, start, { retryAttempts: 3 }),
    ).rejects.toThrow('Outbound policy enforcement failed');
    expect(apply).toHaveBeenCalledTimes(1);
    expect(stopContainer).toHaveBeenCalledWith('container-1', 10);
  });

  it('installs a routed device policy before its container starts', async () => {
    const { service, stopContainer, start, guardStartup, releaseStartupGuard } =
      createService(
        vi.fn().mockResolvedValue({ status: 'applied', message: 'Routed.' }),
      );
    guardStartup.mockResolvedValue({ token: null, warning: null });

    await expect(
      service.startWithPolicy({ ...routedApp }, start, { retryAttempts: 1 }),
    ).resolves.toMatchObject({ status: 'applied' });

    expect(guardStartup).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'app-1', networkIp: '10.1.0.2' }),
    );
    expect(guardStartup.mock.invocationCallOrder[0]).toBeLessThan(
      start.mock.invocationCallOrder[0],
    );
    expect(releaseStartupGuard).not.toHaveBeenCalled();
    expect(stopContainer).not.toHaveBeenCalled();
  });

  it('stops an unrestricted routed device whose policy cannot be installed', async () => {
    const { service, stopContainer, start } = createService(
      vi.fn().mockResolvedValue({ status: 'error', message: 'Agent down.' }),
    );

    await expect(
      service.startWithPolicy({ ...routedApp }, start, { retryAttempts: 1 }),
    ).rejects.toThrow('Outbound policy enforcement failed: Agent down.');
    expect(stopContainer).toHaveBeenCalledWith('container-1', 10);
  });

  it('starts a device whose gateway is down and records a warning', async () => {
    const warning = 'Egress gateway Netherlands is down.';
    const { service, stopContainer, start, append } = createService(
      vi
        .fn()
        .mockResolvedValue({ status: 'applied', message: 'Routed.', warning }),
    );

    await service.startWithPolicy({ ...routedApp }, start, {
      retryAttempts: 1,
    });

    expect(start).toHaveBeenCalled();
    expect(stopContainer).not.toHaveBeenCalled();
    expect(append).toHaveBeenCalledWith(
      'app-1',
      expect.stringContaining('egress gateway'),
      { message: warning },
    );
  });
});
