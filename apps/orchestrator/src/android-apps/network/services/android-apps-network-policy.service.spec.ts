import { describe, it, expect, vi, type Mock } from 'vitest';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidAppsNetworkPolicyService } from './android-apps-network-policy.service';
import type { NetworkPolicyTargetsPort } from '../../../network-policy/contracts/network-policy-targets.port';
import {
  FirewallReconciliationSupersededError,
  NetworkPolicyService,
} from '../../../network-policy/services/network-policy.service';

it('applies workflow CIDR deltas to the latest administrative replacement', async () => {
  let stored = {
    id: 'app',
    status: AndroidApplicationStatus.Stopped as AndroidApplicationStatus,
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '["192.0.2.1/32"]',
  };
  const saveNetworkPolicyConfiguration = vi.fn(
    async (_app: AndroidApplication, update: Partial<AndroidApplication>) => {
      stored = { ...stored, ...update };
      return true;
    },
  );
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  saveNetworkPolicyConfiguration.mockImplementationOnce(
    async (_app, update) => {
      entered();
      await held;
      stored = { ...stored, ...update };
      return true;
    },
  );
  const service = new AndroidAppsNetworkPolicyService(
    { reconcilePolicy: vi.fn() } as never,
    { decorate: (app: AndroidApplication) => app } as never,
    { reconcileById: async () => ({ ...stored }) } as never,
    { saveNetworkPolicyConfiguration } as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    new AndroidAppsPolicyGate(),
  );

  const replacement = service.updateNetworkPolicy(
    'app',
    { networkPolicyAllowCidrs: ['198.51.100.1/32', '198.51.100.2/32'] },
    false,
  );
  await started;
  try {
    await expect(
      service.changeAllowedCidr(
        'app',
        { operation: 'add', cidr: '203.0.113.1' },
        false,
      ),
    ).rejects.toThrow('A network policy change is already in progress');
  } finally {
    release();
    await replacement;
  }
  await service.changeAllowedCidr(
    'app',
    { operation: 'add', cidr: '203.0.113.1' },
    false,
  );
  await service.changeAllowedCidr(
    'app',
    { operation: 'remove', cidr: '198.51.100.2' },
    false,
  );
  expect(JSON.parse(stored.networkPolicyAllowCidrs)).toEqual([
    '198.51.100.1/32',
    '203.0.113.1/32',
  ]);
  await expect(
    service.changeAllowedCidr(
      'app',
      { operation: 'add', cidr: '0.0.0.0/0' },
      false,
    ),
  ).rejects.toThrow(
    'You do not have permission to allow broad internet access.',
  );
  expect(saveNetworkPolicyConfiguration).toHaveBeenCalledTimes(3);
});

describe('reconcileNetworkPolicies', () => {
  const create = (reconcile: Mock, listStoredEntities: Mock) =>
    new AndroidAppsNetworkPolicyService(
      {} as never,
      { listStoredEntities } as never,
      {} as never,
      {} as never,
      { reconcile } as never,
      {} as never,
      new AndroidAppsPolicyGate(),
    );

  it('reads the inventory again and retries once when a newer snapshot won', async () => {
    const listStored = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'old' }])
      .mockResolvedValueOnce([{ id: 'old' }, { id: 'new' }]);
    const reconcile = vi
      .fn()
      .mockRejectedValueOnce(new FirewallReconciliationSupersededError())
      .mockResolvedValueOnce(undefined);

    await expect(
      create(reconcile, listStored).reconcileNetworkPolicies(),
    ).resolves.toEqual({ reconciled: 2 });
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(reconcile).toHaveBeenLastCalledWith(expect.any(Number));
  });

  it('keeps the rules of the other kinds of machine and counts the devices', async () => {
    const target = (id: string) => ({
      id,
      containerId: `container-${id}`,
      networkName: `network-${id}`,
      networkPolicyEnabled: true,
      networkPolicyAllowCidrs: '[]',
      networkPolicyAllowInternet: false,
      networkPolicyRevision: 1,
      egressGatewayId: null,
    });
    const sourceOf = (id: string): NetworkPolicyTargetsPort => ({
      findRestrictedRuntimePolicyTargets: async () => [target(id)],
    });
    const agentReconcile = vi.fn().mockResolvedValue({ status: 'applied' });
    const policies = new NetworkPolicyService(
      { get: () => [] } as never,
      {
        observeStartupRuntime: async () => ({
          state: 'live',
          address: '10.1.0.2',
        }),
      } as never,
      {} as never,
      { getSidecarIp: async () => null } as never,
      { reconcile: agentReconcile } as never,
      { isEnabled: () => true } as never,
      {} as never,
      {} as never,
      [sourceOf('device'), sourceOf('workspace')],
    );
    const reconcile = vi.fn((startedAt: number) =>
      policies.reconcile(startedAt),
    );

    await expect(
      create(
        reconcile,
        vi.fn().mockResolvedValue([target('device')]),
      ).reconcileNetworkPolicies(),
    ).resolves.toEqual({ reconciled: 1 });

    expect(agentReconcile).toHaveBeenCalledWith(
      [
        expect.objectContaining({ applicationId: 'device' }),
        expect.objectContaining({ applicationId: 'workspace' }),
      ],
      expect.any(Number),
    );
  });

  it('surfaces a second superseded snapshot and other failures', async () => {
    const listStored = vi.fn().mockResolvedValue([]);
    const superseded = vi
      .fn()
      .mockRejectedValue(new FirewallReconciliationSupersededError());
    await expect(
      create(superseded, listStored).reconcileNetworkPolicies(),
    ).rejects.toMatchObject({ status: 503 });
    expect(superseded).toHaveBeenCalledTimes(2);

    const failing = vi.fn().mockRejectedValue(new Error('incomplete'));
    await expect(
      create(failing, listStored).reconcileNetworkPolicies(),
    ).rejects.toThrow('incomplete');
    expect(failing).toHaveBeenCalledTimes(1);
  });
});

describe('internet-only access', () => {
  const setup = (networkPolicyAllowInternet: boolean) => {
    let stored = {
      id: 'app',
      status: AndroidApplicationStatus.Stopped as AndroidApplicationStatus,
      networkPolicyEnabled: true,
      networkPolicyAllowCidrs: '[]',
      networkPolicyAllowInternet,
    };
    const saveNetworkPolicyConfiguration = vi.fn(
      async (_app: AndroidApplication, update: Partial<AndroidApplication>) => {
        stored = { ...stored, ...update };
        return true;
      },
    );
    const service = new AndroidAppsNetworkPolicyService(
      { reconcilePolicy: vi.fn() } as never,
      { decorate: (app: AndroidApplication) => app } as never,
      { reconcileById: async () => ({ ...stored }) } as never,
      { saveNetworkPolicyConfiguration } as never,
      {} as never,
      { assertEnabled: vi.fn() } as never,
      new AndroidAppsPolicyGate(),
    );
    return { service, saveNetworkPolicyConfiguration, current: () => stored };
  };

  it('saves the switch for accounts that may use the internet', async () => {
    const { service, current } = setup(false);
    await service.updateNetworkPolicy(
      'app',
      { networkPolicyAllowInternet: true },
      true,
    );
    expect(current().networkPolicyAllowInternet).toBe(true);
  });

  it.each([
    ['turning it on', false, { networkPolicyAllowInternet: true }],
    [
      'editing destinations while it is on',
      true,
      { networkPolicyAllowCidrs: ['192.168.1.2/32'] },
    ],
  ])('needs internet permission for %s', async (_case, enabled, update) => {
    const { service, saveNetworkPolicyConfiguration } = setup(enabled);
    await expect(
      service.updateNetworkPolicy('app', update, false),
    ).rejects.toThrow('permission to allow broad internet access');
    expect(saveNetworkPolicyConfiguration).not.toHaveBeenCalled();
  });

  it('lets accounts without internet permission return to approved destinations', async () => {
    const { service, current } = setup(true);
    await service.updateNetworkPolicy(
      'app',
      { networkPolicyAllowInternet: false },
      false,
    );
    expect(current().networkPolicyAllowInternet).toBe(false);
  });
});
