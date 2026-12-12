import { ConfigService } from '@nestjs/config';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { NetworkPolicyTarget } from '../../android-apps/contracts/android-apps-runtime-inventory.port';
import type { DockerNetworkRuntimePort } from '../../docker/contracts/docker-network-runtime.port';
import type { DockerSidecarNetworkPort as DockerSidecarPort } from '../../docker/contracts/docker-sidecar-network.port';
import {
  FirewallAgentClientService,
  FirewallAgentStaleError,
} from './firewall-agent-client.service';
import {
  FirewallReconciliationSupersededError,
  NetworkPolicyService,
} from './network-policy.service';
import type { NetworkPolicyRuntimeService } from './network-policy-runtime.service';

describe('disabled firewall policy enforcement', () => {
  const agent = { apply: jest.fn(), remove: jest.fn() };
  const getContainerIp = jest.fn();
  const service = new NetworkPolicyService(
    {} as ConfigService,
    { getContainerIp } as unknown as NetworkPolicyRuntimeService,
    {} as DockerNetworkRuntimePort,
    {} as DockerSidecarPort,
    agent as unknown as FirewallAgentClientService,
    { isEnabled: () => false } as unknown as FeatureFlagsService,
  );

  it.each([false, true])(
    'skips unrestricted apps and rejects restricted enforcement (%s) without touching host rules',
    async (networkPolicyEnabled) => {
      const result = await service.apply({
        id: 'app-1',
        containerId: 'container-1',
        networkPolicyEnabled,
      } as NetworkPolicyTarget);
      expect(result.status).toBe(networkPolicyEnabled ? 'error' : 'skipped');
      expect(agent.apply).not.toHaveBeenCalled();
      expect(agent.remove).not.toHaveBeenCalled();
      expect(getContainerIp).not.toHaveBeenCalled();
    },
  );
});

describe('manual firewall reconciliation completeness', () => {
  const app = (id: string): NetworkPolicyTarget => ({
    id,
    containerId: `container-${id}`,
    networkName: `network-${id}`,
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '[]',
    networkPolicyAllowInternet: false,
    networkPolicyRevision: 1,
  });

  const setup = () => {
    const observeStartupRuntime = jest.fn();
    const agent = {
      reconcile: jest.fn().mockResolvedValue({ status: 'applied' }),
      apply: jest.fn().mockResolvedValue({ status: 'applied' }),
    };
    const service = new NetworkPolicyService(
      { get: () => [] } as unknown as ConfigService,
      { observeStartupRuntime } as unknown as NetworkPolicyRuntimeService,
      {} as DockerNetworkRuntimePort,
      { getSidecarIp: async () => null } as unknown as DockerSidecarPort,
      agent as unknown as FirewallAgentClientService,
      { isEnabled: () => true } as unknown as FeatureFlagsService,
    );
    return { service, agent, observeStartupRuntime };
  };

  it('retains installed policies when a live runtime address is unavailable', async () => {
    const { service, agent, observeStartupRuntime } = setup();
    observeStartupRuntime
      .mockResolvedValueOnce({ state: 'live', address: null })
      .mockResolvedValueOnce({ state: 'live', address: '10.1.0.2' });

    await expect(
      service.reconcile([app('unknown'), app('known')], 123),
    ).rejects.toThrow('incomplete');

    expect(agent.reconcile).not.toHaveBeenCalled();
    expect(agent.apply).toHaveBeenCalledWith(
      'known',
      expect.objectContaining({
        containerId: 'container-known',
        generation: 123,
        revision: 1,
      }),
    );
  });

  it('retains installed policies when runtime identity cannot be verified', async () => {
    const { service, agent, observeStartupRuntime } = setup();
    observeStartupRuntime.mockResolvedValue({
      state: 'uncertain',
      reason: 'engine unavailable',
    });
    await expect(service.reconcile([app('unknown')], 123)).rejects.toThrow(
      'incomplete',
    );
    expect(agent.reconcile).not.toHaveBeenCalled();
    expect(agent.apply).not.toHaveBeenCalled();
  });

  it('prunes a complete snapshot only after observing inactive runtimes', async () => {
    const { service, agent, observeStartupRuntime } = setup();
    observeStartupRuntime.mockResolvedValue({ state: 'inactive' });
    await service.reconcile([app('stopped')], 123);
    expect(agent.reconcile).toHaveBeenCalledWith([], 123);
  });
});

describe('stale firewall agent responses', () => {
  const app: NetworkPolicyTarget = {
    id: 'app-1',
    containerId: 'container-1',
    networkName: 'network-1',
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '[]',
    networkPolicyAllowInternet: false,
    networkPolicyRevision: 2,
  };

  const setup = () => {
    const agent = {
      reconcile: jest.fn(),
      apply: jest.fn(),
      refresh: jest.fn(),
      remove: jest.fn(),
    };
    const runtimes = {
      observeStartupRuntime: jest
        .fn()
        .mockResolvedValue({ state: 'live', address: '10.1.0.2' }),
      getContainerIp: jest.fn().mockResolvedValue('10.1.0.2'),
    };
    const service = new NetworkPolicyService(
      { get: () => [] } as unknown as ConfigService,
      runtimes as unknown as NetworkPolicyRuntimeService,
      {
        getOrchestratorIp: async () => null,
        getNetworkGateway: async () => null,
      } as unknown as DockerNetworkRuntimePort,
      { getSidecarIp: async () => null } as unknown as DockerSidecarPort,
      agent as unknown as FirewallAgentClientService,
      {
        isEnabled: () => true,
        assertEnabled: () => undefined,
      } as unknown as FeatureFlagsService,
    );
    return { service, agent };
  };

  it('reports a superseded application policy without removing rules', async () => {
    const { service, agent } = setup();
    agent.apply.mockRejectedValue(new FirewallAgentStaleError());

    await expect(service.apply(app, 100)).resolves.toEqual({
      status: 'error',
      message: expect.stringContaining('newer network policy'),
      stale: true,
    });
    expect(agent.remove).not.toHaveBeenCalled();
  });

  it('reports a stale viewer refresh the same way', async () => {
    const { service, agent } = setup();
    agent.refresh.mockRejectedValue(new FirewallAgentStaleError());

    await expect(service.refreshViewerPolicy(app)).resolves.toMatchObject({
      status: 'error',
      stale: true,
    });
  });

  it('sends internet-only access to the agent with the Rebroid destinations', async () => {
    const { service, agent } = setup();
    agent.apply.mockResolvedValue({ status: 'applied' });

    const result = await service.apply(
      {
        ...app,
        networkPolicyAllowInternet: true,
        networkPolicyAllowCidrs: '["192.168.1.20/32"]',
      },
      100,
    );

    expect(result).toMatchObject({
      status: 'applied',
      message: expect.stringContaining('internet-only'),
    });
    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({
        allowInternet: true,
        allowCidrs: ['192.168.1.20/32'],
        containerIp: '10.1.0.2',
      }),
    );
  });

  it('leaves the internet flag out of approved-destinations policies', async () => {
    const { service, agent } = setup();
    agent.apply.mockResolvedValue({ status: 'applied' });

    await service.apply(app, 100);

    expect(agent.apply.mock.calls[0][1]).not.toHaveProperty('allowInternet');
  });

  it('keeps other agent failures distinct from stale ones', async () => {
    const { service, agent } = setup();
    agent.apply.mockRejectedValue(new Error('agent down'));

    const result = await service.apply(app, 100);
    expect(result).toEqual({ status: 'error', message: 'agent down' });
  });

  it('treats a superseded snapshot as changing nothing and skips per-app writes', async () => {
    const { service, agent } = setup();
    agent.reconcile.mockRejectedValue(new FirewallAgentStaleError());

    await expect(service.reconcile([app], 100)).rejects.toBeInstanceOf(
      FirewallReconciliationSupersededError,
    );
    expect(agent.apply).not.toHaveBeenCalled();
    expect(agent.remove).not.toHaveBeenCalled();
  });

  it('lets startup restore retry a superseded snapshot with a fresh inventory', async () => {
    const { service, agent } = setup();
    agent.reconcile.mockRejectedValue(new FirewallAgentStaleError());

    await expect(
      service.restoreAtStartup([{ ...app, containerId: 'container-1' }], 100),
    ).resolves.toMatchObject({
      complete: false,
      superseded: true,
      unverified: [expect.objectContaining({ id: 'app-1' })],
    });
    expect(agent.apply).not.toHaveBeenCalled();
  });

  it('still falls back to per-app writes when the snapshot fails otherwise', async () => {
    const { service, agent } = setup();
    agent.reconcile.mockRejectedValue(new Error('agent down'));
    agent.apply.mockResolvedValue({ status: 'applied' });

    await expect(service.reconcile([app], 100)).rejects.toThrow('incomplete');
    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ generation: 100, revision: 2 }),
    );
  });
});
