import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  NetworkPolicyTarget,
  NetworkPolicyTargetsPort,
  RestrictedRuntimePolicyTarget,
} from '../contracts/network-policy-targets.port';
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
import type { EgressGatewaysPort } from '../../egress-gateways/contracts/egress-gateways.port';
import type { DockerEgressNetworksPort } from '../../docker/contracts/docker-egress-networks.port';

const sourceOf = (
  ...targets: NetworkPolicyTarget[]
): NetworkPolicyTargetsPort => ({
  findRestrictedRuntimePolicyTargets: async () =>
    targets as RestrictedRuntimePolicyTarget[],
});

describe('disabled firewall policy enforcement', () => {
  const agent = { apply: vi.fn(), remove: vi.fn() };
  const getContainerIp = vi.fn();
  const service = new NetworkPolicyService(
    {} as ConfigService,
    { getContainerIp } as unknown as NetworkPolicyRuntimeService,
    {} as DockerNetworkRuntimePort,
    {} as DockerSidecarPort,
    agent as unknown as FirewallAgentClientService,
    { isEnabled: () => false } as unknown as FeatureFlagsService,
    {} as EgressGatewaysPort,
    {} as DockerEgressNetworksPort,
    [],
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
    egressGatewayId: null,
  });

  const setup = (...sources: NetworkPolicyTargetsPort[]) => {
    const observeStartupRuntime = vi.fn();
    const agent = {
      reconcile: vi.fn().mockResolvedValue({ status: 'applied' }),
      apply: vi.fn().mockResolvedValue({ status: 'applied' }),
    };
    const service = new NetworkPolicyService(
      { get: () => [] } as unknown as ConfigService,
      { observeStartupRuntime } as unknown as NetworkPolicyRuntimeService,
      {} as DockerNetworkRuntimePort,
      { getSidecarIp: async () => null } as unknown as DockerSidecarPort,
      agent as unknown as FirewallAgentClientService,
      { isEnabled: () => true } as unknown as FeatureFlagsService,
      {} as EgressGatewaysPort,
      {} as DockerEgressNetworksPort,
      sources,
    );
    return { service, agent, observeStartupRuntime };
  };

  it('retains installed policies when a live runtime address is unavailable', async () => {
    const { service, agent, observeStartupRuntime } = setup(
      sourceOf(app('unknown'), app('known')),
    );
    observeStartupRuntime
      .mockResolvedValueOnce({ state: 'live', address: null })
      .mockResolvedValueOnce({ state: 'live', address: '10.1.0.2' });

    await expect(service.reconcile(123)).rejects.toThrow('incomplete');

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
    const { service, agent, observeStartupRuntime } = setup(
      sourceOf(app('unknown')),
    );
    observeStartupRuntime.mockResolvedValue({
      state: 'uncertain',
      reason: 'engine unavailable',
    });
    await expect(service.reconcile(123)).rejects.toThrow('incomplete');
    expect(agent.reconcile).not.toHaveBeenCalled();
    expect(agent.apply).not.toHaveBeenCalled();
  });

  it('prunes a complete snapshot only after observing inactive runtimes', async () => {
    const { service, agent, observeStartupRuntime } = setup(
      sourceOf(app('stopped')),
    );
    observeStartupRuntime.mockResolvedValue({ state: 'inactive' });
    await service.reconcile(123);
    expect(agent.reconcile).toHaveBeenCalledWith([], 123);
  });

  it('sends the runtimes of every kind of machine in one snapshot', async () => {
    const { service, agent, observeStartupRuntime } = setup(
      sourceOf(app('device')),
      sourceOf({ ...app('workspace'), machineKind: 'container-workspace' }),
    );
    observeStartupRuntime
      .mockResolvedValueOnce({ state: 'live', address: '10.1.0.2' })
      .mockResolvedValueOnce({ state: 'live', address: '10.2.0.2' });

    await service.reconcile(123);

    expect(agent.reconcile).toHaveBeenCalledTimes(1);
    expect(agent.reconcile).toHaveBeenCalledWith(
      [
        expect.objectContaining({ applicationId: 'device' }),
        expect.objectContaining({ applicationId: 'workspace' }),
      ],
      123,
    );
  });

  it('sends nothing while one kind of machine cannot be read', async () => {
    const { service, agent } = setup(sourceOf(app('device')), {
      findRestrictedRuntimePolicyTargets: vi
        .fn()
        .mockRejectedValue(new Error('database is locked')),
    });

    await expect(service.reconcile(123)).rejects.toThrow('database is locked');

    expect(agent.reconcile).not.toHaveBeenCalled();
    expect(agent.apply).not.toHaveBeenCalled();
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
    egressGatewayId: null,
  };

  const setup = () => {
    const agent = {
      reconcile: vi.fn(),
      apply: vi.fn(),
      refresh: vi.fn(),
      remove: vi.fn(),
    };
    const runtimes = {
      observeStartupRuntime: vi
        .fn()
        .mockResolvedValue({ state: 'live', address: '10.1.0.2' }),
      getContainerIp: vi.fn().mockResolvedValue('10.1.0.2'),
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
      {} as EgressGatewaysPort,
      {} as DockerEgressNetworksPort,
      [sourceOf(app)],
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

    await expect(service.reconcile(100)).rejects.toBeInstanceOf(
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

    await expect(service.reconcile(100)).rejects.toThrow('incomplete');
    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ generation: 100, revision: 2 }),
    );
  });
});

describe('egress gateway routing', () => {
  const section = {
    gatewayId: 'gateway-nl',
    gatewayIp: '172.30.0.2',
    egressBridge: 'rbeg0',
    table: 52000,
  };
  const device = (
    overrides: Partial<NetworkPolicyTarget> = {},
  ): NetworkPolicyTarget => ({
    id: 'app-1',
    containerId: 'container-1',
    networkName: 'network-1',
    networkPolicyEnabled: false,
    networkPolicyAllowCidrs: '["203.0.113.10/32"]',
    networkPolicyAllowInternet: false,
    networkPolicyRevision: 3,
    egressGatewayId: 'gateway-nl',
    ...overrides,
  });

  const setup = (
    options: {
      firewall?: boolean;
      section?: typeof section | null;
      sourceBridge?: string | null;
      state?: string;
      fixedIp?: string | null;
      targets?: NetworkPolicyTarget[];
    } = {},
  ) => {
    const agent = {
      reconcile: vi.fn().mockResolvedValue({ status: 'applied' }),
      apply: vi.fn().mockResolvedValue({ status: 'applied' }),
      refresh: vi.fn().mockResolvedValue({ status: 'applied' }),
      remove: vi.fn().mockResolvedValue({ status: 'applied' }),
    };
    const runtimes = {
      observeStartupRuntime: vi
        .fn()
        .mockResolvedValue({ state: 'live', address: '10.1.0.2' }),
      getContainerIp: vi.fn().mockResolvedValue('10.1.0.2'),
    };
    const gateways = {
      resolveEgressSection: vi
        .fn()
        .mockResolvedValue(
          options.section === undefined ? section : options.section,
        ),
      describeGateways: vi.fn().mockResolvedValue(
        new Map([
          [
            'gateway-nl',
            {
              id: 'gateway-nl',
              name: 'Netherlands',
              state: options.state ?? 'connected',
            },
          ],
        ]),
      ),
    };
    const egressNetworks = {
      getBridgeInterface: vi
        .fn()
        .mockResolvedValue(
          options.sourceBridge === undefined
            ? 'br-device1'
            : options.sourceBridge,
        ),
    };
    const firewall = options.firewall ?? true;
    const service = new NetworkPolicyService(
      { get: () => undefined } as unknown as ConfigService,
      runtimes as unknown as NetworkPolicyRuntimeService,
      {
        getOrchestratorIp: async () => '10.1.0.3',
        getNetworkGateway: async () => '10.1.0.1',
        getManagedIpv4Subnet: async () => '10.1.0.0/24',
        getDeviceFixedIp: async () =>
          options.fixedIp === undefined ? '10.1.0.2' : options.fixedIp,
      } as unknown as DockerNetworkRuntimePort,
      { getSidecarIp: async () => null } as unknown as DockerSidecarPort,
      agent as unknown as FirewallAgentClientService,
      {
        isEnabled: () => firewall,
        assertEnabled: () => {
          if (!firewall) throw new Error('feature.firewall is disabled');
        },
      } as unknown as FeatureFlagsService,
      gateways as unknown as EgressGatewaysPort,
      egressNetworks as unknown as DockerEgressNetworksPort,
      [sourceOf(...(options.targets ?? []))],
    );
    return { service, agent, gateways };
  };

  const routed = {
    gatewayIp: '172.30.0.2',
    egressBridge: 'rbeg0',
    sourceBridge: 'br-device1',
    table: 52000,
  };

  it('sends a routing-only policy for an unrestricted routed device', async () => {
    const { service, agent } = setup();

    const result = await service.apply(device(), 100);

    expect(result.status).toBe('applied');
    expect(agent.remove).not.toHaveBeenCalled();
    expect(agent.apply).toHaveBeenCalledWith('app-1', {
      containerId: 'container-1',
      containerIp: '10.1.0.2',
      enabled: false,
      allowCidrs: [],
      generation: 100,
      revision: 3,
      egress: routed,
    });
  });

  it('keeps the filtering of a restricted routed device and adds the route', async () => {
    const { service, agent } = setup();

    await service.apply(
      device({ networkPolicyEnabled: true, networkPolicyAllowInternet: true }),
      100,
    );

    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({
        enabled: true,
        allowInternet: true,
        allowCidrs: ['10.1.0.3/32', '10.1.0.1/32', '203.0.113.10/32'],
        egress: routed,
      }),
    );
  });

  it.each([
    ['the gateway has no address', { section: null }],
    ['the device bridge is unknown', { sourceBridge: null }],
  ])(
    'blocks the internet instead of going direct when %s',
    async (_case, options) => {
      const { service, agent } = setup(options);

      const result = await service.apply(device(), 100);

      expect(result.status).toBe('applied');
      expect(result.warning).toEqual(expect.any(String));
      const [, policy] = agent.apply.mock.calls[0];
      expect(policy).toMatchObject({
        enabled: true,
        allowCidrs: ['10.1.0.3/32', '10.1.0.1/32'],
      });
      expect(policy).not.toHaveProperty('allowInternet');
      expect(policy).not.toHaveProperty('egress');
    },
  );

  it('warns, but still routes, when the gateway is down', async () => {
    const { service, agent } = setup({ state: 'tunnel-down' });

    const result = await service.apply(device(), 100);

    expect(result.warning).toContain(
      'Egress gateway Netherlands is tunnel down',
    );
    expect(agent.apply.mock.calls[0][1]).toMatchObject({ egress: routed });
  });

  it('refuses to run a routed device while the firewall is off', async () => {
    const { service, agent } = setup({ firewall: false });

    const result = await service.apply(device(), 100);

    expect(result.status).toBe('error');
    expect(agent.apply).not.toHaveBeenCalled();
    expect(agent.remove).not.toHaveBeenCalled();
  });

  it('removes the policy of a released unrestricted device', async () => {
    const { service, agent } = setup();

    await service.apply(device({ egressGatewayId: null }), 100);

    expect(agent.apply).not.toHaveBeenCalled();
    expect(agent.remove).toHaveBeenCalledWith('app-1', 'container-1', 100, 3);
  });

  it('installs the routed policy at the fixed IP before the container starts', async () => {
    const { service, agent } = setup();

    const guard = await service.guardStartup(device({ networkIp: '10.1.0.2' }));

    expect(guard.token).toBeNull();
    expect(agent.apply).toHaveBeenCalledTimes(1);
    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({
        containerId: 'container-1',
        containerIp: '10.1.0.2',
        enabled: false,
        egress: routed,
      }),
    );
    expect(agent.apply.mock.calls[0][1]).not.toHaveProperty('startup');
  });

  it.each([
    ['a legacy network', { fixedIp: null }, '10.1.0.2'],
    ['a network that changed since the container was made', {}, '10.1.0.9'],
  ])(
    'guards the whole subnet of a routed device on %s',
    async (_case, options, networkIp) => {
      const { service, agent } = setup(options);

      const guard = await service.guardStartup(device({ networkIp }));

      expect(guard.token).toEqual(expect.any(String));
      expect(agent.apply).toHaveBeenCalledWith(
        'startup-app-1',
        expect.objectContaining({
          containerIp: '10.1.0.0/24',
          enabled: true,
          startup: true,
          allowCidrs: [],
        }),
      );
    },
  );

  it('includes unrestricted routed devices in a reconciliation snapshot', async () => {
    const { service, agent } = setup({ targets: [device()] });

    await service.reconcile(100);

    expect(agent.reconcile).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          applicationId: 'app-1',
          enabled: false,
          egress: routed,
        }),
      ],
      100,
    );
  });
});

describe('runtimes that may not reach Rebroid', () => {
  const workspace = (
    overrides: Partial<NetworkPolicyTarget> = {},
  ): NetworkPolicyTarget => ({
    id: 'workspace-1',
    machineKind: 'container-workspace',
    containerId: 'container-1',
    networkName: 'network-1',
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '["203.0.113.10/32"]',
    networkPolicyAllowInternet: true,
    networkPolicyRevision: 3,
    egressGatewayId: null,
    reachesRebroid: false,
    ...overrides,
  });

  const setup = (defaultAllowDestinations?: string[]) => {
    const agent = { apply: vi.fn().mockResolvedValue({ status: 'applied' }) };
    const networks = {
      getManagedIpv4Subnet: vi.fn().mockResolvedValue('10.1.0.0/28'),
      getDeviceFixedIp: vi.fn().mockResolvedValue('10.1.0.2'),
    };
    const service = new NetworkPolicyService(
      {
        get: (key: string) =>
          key === 'app.networkPolicy.defaultAllowDestinations'
            ? defaultAllowDestinations
            : undefined,
      } as unknown as ConfigService,
      {
        getContainerIp: async () => '10.1.0.2',
      } as unknown as NetworkPolicyRuntimeService,
      {
        getOrchestratorIp: async () => '10.1.0.3',
        getNetworkGateway: async () => '10.1.0.1',
        ...networks,
      } as unknown as DockerNetworkRuntimePort,
      { getSidecarIp: async () => '10.1.0.4' } as unknown as DockerSidecarPort,
      agent as unknown as FirewallAgentClientService,
      {
        isEnabled: () => true,
        assertEnabled: () => undefined,
      } as unknown as FeatureFlagsService,
      {
        resolveEgressSection: async () => ({
          gatewayId: 'gateway-nl',
          gatewayIp: '172.30.0.2',
          egressBridge: 'rbeg0',
          table: 52000,
        }),
        describeGateways: async () => new Map(),
      } as unknown as EgressGatewaysPort,
      {
        getBridgeInterface: async () => 'br-workspace1',
      } as unknown as DockerEgressNetworksPort,
      [],
    );
    return { service, agent, networks };
  };

  it.each([
    ['the usual defaults', undefined],
    ['wider defaults', ['DEFAULT', 'INTERNET', '192.168.1.0/24']],
  ])(
    'blocks the host and allows only its own destinations with %s',
    async (_case, defaults) => {
      const { service, agent } = setup(defaults);

      await service.apply(workspace(), 100);

      expect(agent.apply).toHaveBeenCalledWith('workspace-1', {
        containerId: 'container-1',
        containerIp: '10.1.0.2',
        enabled: true,
        allowCidrs: ['203.0.113.10/32'],
        allowInternet: true,
        generation: 100,
        revision: 3,
        blockHost: true,
      });
    },
  );

  it('blocks the host for a routed runtime without destination filtering', async () => {
    const { service, agent } = setup();

    await service.apply(
      workspace({ networkPolicyEnabled: false, egressGatewayId: 'gateway-nl' }),
      100,
    );

    expect(agent.apply.mock.calls[0][1]).toMatchObject({
      enabled: false,
      blockHost: true,
      egress: { gatewayIp: '172.30.0.2' },
    });
  });

  it('blocks the host while the runtime starts', async () => {
    const { service, agent } = setup();

    await service.guardStartup(workspace());

    expect(agent.apply).toHaveBeenCalledWith(
      'startup-workspace-1',
      expect.objectContaining({
        containerIp: '10.1.0.0/28',
        startup: true,
        blockHost: true,
      }),
    );
  });

  it.each([
    ['container-workspace', 'container-workspace'],
    [undefined, 'android'],
  ])(
    'guards the network of the machine of its own kind (%s)',
    async (machineKind, expected) => {
      const { service, networks } = setup();
      const owner = { kind: expected, id: 'workspace-1' };

      await service.guardStartup(workspace({ machineKind }));
      await service.guardStartup(
        workspace({
          machineKind,
          egressGatewayId: 'gateway-nl',
          networkIp: '10.1.0.2',
        }),
      );

      expect(networks.getManagedIpv4Subnet.mock.calls).toEqual([
        [owner, 'network-1'],
      ]);
      expect(networks.getDeviceFixedIp.mock.calls).toEqual([
        [owner, 'network-1'],
      ]);
    },
  );

  it('blocks the host in the full policy installed before the start', async () => {
    const { service, agent } = setup();

    await service.guardStartup(
      workspace({ egressGatewayId: 'gateway-nl', networkIp: '10.1.0.2' }),
    );

    expect(agent.apply).toHaveBeenCalledWith(
      'workspace-1',
      expect.objectContaining({ blockHost: true }),
    );
  });

  it.each([undefined, true])(
    'leaves the policies of a runtime that may reach Rebroid as they are (%s)',
    async (reachesRebroid) => {
      const { service, agent } = setup();
      const device = workspace({ machineKind: undefined, reachesRebroid });

      await service.apply(device, 100);
      await service.guardStartup(device);

      const [[, live], [, startup]] = agent.apply.mock.calls;
      expect(live).not.toHaveProperty('blockHost');
      expect(live.allowCidrs).toEqual([
        '10.1.0.3/32',
        '10.1.0.1/32',
        '10.1.0.4/32',
        '203.0.113.10/32',
      ]);
      expect(startup).not.toHaveProperty('blockHost');
    },
  );
});
