import { describe, it, expect, vi } from 'vitest';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidAppsEgressRouteService } from './android-apps-egress-route.service';

type StoredDevice = Pick<
  AndroidApplication,
  'id' | 'status' | 'containerId' | 'networkPolicyEnabled' | 'egressGatewayId'
>;

const setup = (initial: Partial<StoredDevice> = {}) => {
  const devices = new Map<string, StoredDevice>();
  const store = (device: Partial<StoredDevice> & { id: string }) =>
    devices.set(device.id, {
      status: AndroidApplicationStatus.Running,
      containerId: `container-${device.id}`,
      networkPolicyEnabled: false,
      egressGatewayId: null,
      ...device,
    });
  store({ id: 'app', ...initial });
  const enabled = new Set(['feature.firewall', 'feature.egress-gateways']);
  const stable = { held: false, beforeRun: () => undefined as void };
  const features = {
    assertEnabled: vi.fn((key: string) => {
      if (!enabled.has(key)) throw new Error(`${key} is disabled`);
    }),
    runWithStableFlags: vi.fn(async <T>(operation: () => Promise<T>) => {
      stable.beforeRun();
      stable.held = true;
      try {
        return await operation();
      } finally {
        stable.held = false;
      }
    }),
  };
  const gate = new AndroidAppsPolicyGate();
  const applied: { id: string; egressGatewayId: string | null }[] = [];
  const network = {
    applyStoredPolicy: vi.fn(async (id: string) => {
      const device = devices.get(id)!;
      applied.push({ id, egressGatewayId: device.egressGatewayId });
      return { ...device } as AndroidApplication;
    }),
    reconcileNetworkPolicies: vi.fn().mockResolvedValue({ reconciled: 2 }),
  };
  const runtimeNetwork = {
    reconcilePolicy: vi.fn<
      (
        ...args: [AndroidApplication]
      ) => Promise<{ status: string; message: string }>
    >(async () => ({ status: 'applied', message: 'Applied.' })),
  };
  const savedWithStableFlags: boolean[] = [];
  const writer = {
    saveEgressRoute: vi.fn(
      async ({ id }: AndroidApplication, gatewayId: string | null) => {
        savedWithStableFlags.push(stable.held);
        const device = devices.get(id)!;
        if (device.status === AndroidApplicationStatus.Provisioning)
          return false;
        device.egressGatewayId = gatewayId;
        return true;
      },
    ),
  };
  let reapplier: ((gatewayId: string) => Promise<void>) | undefined;
  const unregister = vi.fn();
  const unregisterDevices = vi.fn();
  const gateways = {
    describeGateways: vi.fn(
      async (ids: readonly string[]) =>
        new Map(
          ids
            .filter((id) => id === 'gateway-nl')
            .map((id) => [
              id,
              { id, name: 'Netherlands', state: 'connected' as const },
            ]),
        ),
    ),
    registerRouteReapplier: vi.fn((callback: typeof reapplier) => {
      reapplier = callback;
      return unregister;
    }),
    registerRoutedDevices: vi.fn(() => unregisterDevices),
  };
  const repository = {
    findRunningIdsByEgressGateway: vi.fn(async (gatewayId: string) =>
      [...devices.values()]
        .filter(
          (device) =>
            device.egressGatewayId === gatewayId &&
            device.status === AndroidApplicationStatus.Running,
        )
        .map(({ id }) => id),
    ),
  };
  const service = new AndroidAppsEgressRouteService(
    gate,
    {
      reconcileById: vi.fn(async (id: string) => ({ ...devices.get(id)! })),
    } as never,
    writer as never,
    network as never,
    runtimeNetwork as never,
    repository as never,
    features as never,
    gateways as never,
  );
  service.onModuleInit();
  return {
    service,
    devices,
    store,
    enabled,
    gate,
    applied,
    network,
    runtimeNetwork,
    writer,
    reapply: (gatewayId: string) => reapplier!(gatewayId),
    unregister,
    unregisterDevices,
    stable,
    savedWithStableFlags,
  };
};

describe('AndroidAppsEgressRouteService', () => {
  it('stores the gateway and applies the routed policy through the policy gate', async () => {
    const { service, devices, applied } = setup();

    await service.setEgressRoute('app', 'gateway-nl');

    expect(devices.get('app')!.egressGatewayId).toBe('gateway-nl');
    expect(applied).toEqual([{ id: 'app', egressGatewayId: 'gateway-nl' }]);
  });

  it('hands the current route to beforeChange in the gate before saving the new one', async () => {
    const { service, devices, gate, writer } = setup({
      egressGatewayId: 'gateway-nl',
    });
    const seen: { previous: string | null; saved: boolean; busy: boolean }[] =
      [];

    await service.setEgressRoute('app', null, {
      beforeChange: async (previous) => {
        const busy = await gate.run('app', async () => false).catch(() => true);
        seen.push({
          previous,
          saved: writer.saveEgressRoute.mock.calls.length > 0,
          busy,
        });
      },
    });

    expect(seen).toEqual([
      { previous: 'gateway-nl', saved: false, busy: true },
    ]);
    expect(devices.get('app')!.egressGatewayId).toBeNull();
  });

  it('keeps the route when beforeChange fails', async () => {
    const { service, devices, applied } = setup();

    await expect(
      service.setEgressRoute('app', 'gateway-nl', {
        beforeChange: () => Promise.reject(new Error('record failed')),
      }),
    ).rejects.toThrow('record failed');
    expect(devices.get('app')!.egressGatewayId).toBeNull();
    expect(applied).toEqual([]);
  });

  it('releases the route back to Direct and applies it', async () => {
    const { service, devices, applied } = setup({
      egressGatewayId: 'gateway-nl',
    });

    await service.setEgressRoute('app', null);

    expect(devices.get('app')!.egressGatewayId).toBeNull();
    expect(applied).toEqual([{ id: 'app', egressGatewayId: null }]);
  });

  it('waits for no other policy change of the same device', async () => {
    const { service, gate, writer } = setup();
    let release!: () => void;
    const held = gate.run(
      'app',
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    await expect(service.setEgressRoute('app', 'gateway-nl')).rejects.toThrow(
      'already in progress',
    );
    expect(writer.saveEgressRoute).not.toHaveBeenCalled();
    release();
    await held;
  });

  it.each(['feature.firewall', 'feature.egress-gateways'])(
    'refuses to assign a gateway while %s is off',
    async (feature) => {
      const { service, enabled, writer } = setup();
      enabled.delete(feature);

      await expect(service.setEgressRoute('app', 'gateway-nl')).rejects.toThrow(
        `${feature} is disabled`,
      );
      expect(writer.saveEgressRoute).not.toHaveBeenCalled();
    },
  );

  it('checks the features and saves a new route while flags are stable', async () => {
    const { service, savedWithStableFlags, devices } = setup();

    await service.setEgressRoute('app', 'gateway-nl');

    expect(savedWithStableFlags).toEqual([true]);
    expect(devices.get('app')!.egressGatewayId).toBe('gateway-nl');
  });

  it('refuses a route when a feature was turned off before the flags were stable', async () => {
    const { service, enabled, stable, writer, applied } = setup();
    stable.beforeRun = () => {
      enabled.delete('feature.egress-gateways');
    };

    await expect(service.setEgressRoute('app', 'gateway-nl')).rejects.toThrow(
      'disabled',
    );
    expect(writer.saveEgressRoute).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
  });

  it('allows releasing a route while the feature is off', async () => {
    const { service, enabled, devices } = setup({
      egressGatewayId: 'gateway-nl',
    });
    enabled.clear();

    await service.setEgressRoute('app', null);

    expect(devices.get('app')!.egressGatewayId).toBeNull();
  });

  it('refuses an unknown gateway', async () => {
    const { service, writer } = setup();

    await expect(
      service.setEgressRoute('app', 'gateway-missing'),
    ).rejects.toMatchObject({ status: 400 });
    expect(writer.saveEgressRoute).not.toHaveBeenCalled();
  });

  it('refuses to change the route while the device starts', async () => {
    const { service, applied } = setup({
      status: AndroidApplicationStatus.Provisioning,
    });

    await expect(
      service.setEgressRoute('app', 'gateway-nl'),
    ).rejects.toMatchObject({ status: 409 });
    expect(applied).toEqual([]);
  });

  it('re-applies the running devices of a gateway when the gateway asks', async () => {
    const { store, reapply, runtimeNetwork, network } = setup({
      egressGatewayId: 'gateway-nl',
    });
    store({ id: 'other', egressGatewayId: 'gateway-de' });
    store({
      id: 'stopped',
      egressGatewayId: 'gateway-nl',
      status: AndroidApplicationStatus.Stopped,
    });

    await reapply('gateway-nl');

    expect(runtimeNetwork.reconcilePolicy.mock.calls).toEqual([
      [expect.objectContaining({ id: 'app' })],
    ]);
    expect(network.reconcileNetworkPolicies).not.toHaveBeenCalled();
  });

  it('falls back to one complete snapshot when a device policy is refused', async () => {
    const { store, reapply, runtimeNetwork, network } = setup({
      egressGatewayId: 'gateway-nl',
    });
    store({ id: 'second', egressGatewayId: 'gateway-nl' });
    runtimeNetwork.reconcilePolicy
      .mockResolvedValueOnce({
        status: 'error',
        message: 'Conflicting egress route.',
      })
      .mockResolvedValueOnce({
        status: 'error',
        message: 'Conflicting egress route.',
      });

    await reapply('gateway-nl');

    expect(network.reconcileNetworkPolicies).toHaveBeenCalledTimes(1);
    // The devices record the outcome of the snapshot afterwards.
    expect(runtimeNetwork.reconcilePolicy).toHaveBeenCalledTimes(4);
  });

  it('stops listening to the gateway module when it shuts down', () => {
    const { service, unregister, unregisterDevices } = setup();
    service.onModuleDestroy();
    expect(unregister).toHaveBeenCalled();
    expect(unregisterDevices).toHaveBeenCalled();
  });
});
