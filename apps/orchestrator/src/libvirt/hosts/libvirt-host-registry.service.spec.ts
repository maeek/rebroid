import { Logger } from '@nestjs/common';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { HostState } from '../contracts/libvirt-host';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { FakeTransport } from '../testing/fake-libvirt';
import { HostKeyPins } from './host-key-pins';
import { HostPrivateKeys } from './host-private-keys';
import { LibvirtHostRegistry } from './libvirt-host-registry.service';

const localRecord = (overrides: Partial<LibvirtHost> = {}): LibvirtHost => ({
  id: 'local',
  kind: 'local',
  name: 'This host',
  enabled: true,
  poolSize: 3,
  address: null,
  port: null,
  username: null,
  pinnedFingerprint: null,
  publicKey: null,
  sealedPrivateKey: null,
  pendingPublicKey: null,
  pendingSealedPrivateKey: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const setup = (
  options: { localHostEnabled?: boolean; featureOn?: boolean } = {},
) => {
  const featureSubscribers = new Set<() => void>();
  let featureOn = options.featureOn ?? false;
  const records: LibvirtHost[] = [];
  const transport = new FakeTransport();
  const config = {
    get: (key: string) =>
      key === 'app.libvirt.localHostEnabled'
        ? (options.localHostEnabled ?? true)
        : undefined,
  };
  const repository = {
    syncLocalHost: jest.fn(async (enabled: boolean) => {
      const existing = records.find(({ id }) => id === 'local');
      if (existing) existing.enabled = enabled;
      else if (enabled) records.push(localRecord());
    }),
    list: jest.fn(async () => records.map((record) => ({ ...record }))),
  };
  const features = {
    isEnabled: () => featureOn,
    registerSupportSource: () => () => undefined,
    refreshSupport: () => undefined,
    subscribe: (subscriber: () => void) => {
      featureSubscribers.add(subscriber);
      return () => featureSubscribers.delete(subscriber);
    },
  };
  const hooks = new HostConnectionHooks();
  const registry = new LibvirtHostRegistry(
    config as never,
    repository as never,
    features as never,
    hooks,
    noHostMetrics as never,
    () => transport,
    new HostPrivateKeys(),
    new HostKeyPins(repository as never),
  );
  const setFeature = async (on: boolean) => {
    featureOn = on;
    featureSubscribers.forEach((subscriber) => subscriber());
    await jest.advanceTimersByTimeAsync(0);
  };
  return { registry, transport, repository, setFeature, records, hooks };
};

beforeEach(() => {
  Logger.overrideLogger(false);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('LibvirtHostRegistry', () => {
  it('lists the local host as disabled without opening a connection while the feature is off', async () => {
    const { registry, transport } = setup({ featureOn: false });
    await registry.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);

    expect(registry.list()).toEqual([
      {
        id: 'local',
        name: 'This host',
        kind: 'local',
        state: { state: 'disabled' },
      },
    ]);
    expect(transport.opened).toHaveLength(0);
    await registry.onModuleDestroy();
  });

  it('connects every enabled host when the feature is on and reports the state changes', async () => {
    const { registry, setFeature } = setup();
    await registry.onApplicationBootstrap();
    const seen: Array<[string, HostState['state']]> = [];
    registry.subscribe((hostId, state) => seen.push([hostId, state.state]));

    await setFeature(true);
    expect(registry.list()[0].state.state).toBe('connected');
    expect(seen).toEqual([
      ['local', 'connecting'],
      ['local', 'connected'],
    ]);
    await registry.onModuleDestroy();
  });

  it('closes the connections and refuses calls when the feature is turned off, and connects again when it is turned on', async () => {
    const { registry, transport, setFeature } = setup({ featureOn: true });
    await registry.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(registry.list()[0].state.state).toBe('connected');
    expect(transport.live).toHaveLength(4);
    await expect(
      registry.call(
        'local',
        { procedure: 'probe', kind: 'read' },
        async () => 'ok',
      ),
    ).resolves.toBe('ok');

    await setFeature(false);
    expect(registry.list()[0].state).toEqual({ state: 'disabled' });
    expect(transport.live).toHaveLength(0);
    await expect(
      registry.call(
        'local',
        { procedure: 'probe', kind: 'read' },
        async () => 'ok',
      ),
    ).rejects.toMatchObject({ kind: 'HostUnavailable' });

    await setFeature(true);
    expect(registry.list()[0].state.state).toBe('connected');
    await registry.onModuleDestroy();
    expect(transport.live).toHaveLength(0);
  });

  it('hides the local host while the deployment config leaves it off, but keeps its record', async () => {
    const { registry, transport, records, repository } = setup({
      localHostEnabled: false,
      featureOn: true,
    });
    records.push(localRecord());
    await registry.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);

    expect(registry.list()).toEqual([]);
    expect(repository.syncLocalHost).toHaveBeenCalledWith(false);
    expect(records).toHaveLength(1);
    expect(transport.opened).toHaveLength(0);
    await registry.onModuleDestroy();
  });

  it('answers NotFound for a host it does not know', async () => {
    const { registry } = setup();
    await registry.onApplicationBootstrap();
    expect(() => registry.connection('unknown')).toThrow(
      expect.objectContaining({ kind: 'NotFound' }),
    );
    await registry.onModuleDestroy();
  });

  it('has forgotten a removed host by the time its disconnect hook runs', async () => {
    const { registry, records, hooks } = setup({ featureOn: true });
    records.push(localRecord(), localRecord({ id: 'second', name: 'Second' }));
    await registry.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    const seen: Array<[string, HostState['state']]> = [];
    registry.subscribe((hostId, state) => seen.push([hostId, state.state]));
    const listedAtDisconnect: string[][] = [];
    hooks.add({
      disconnected: (hostId) => {
        if (hostId === 'second') {
          listedAtDisconnect.push(registry.list().map((host) => host.id));
        }
      },
    });

    records.splice(
      records.findIndex(({ id }) => id === 'second'),
      1,
    );
    await registry.refresh();

    expect(listedAtDisconnect).toEqual([['local']]);
    expect(seen).toContainEqual(['second', 'disabled']);
    await registry.onModuleDestroy();
  });
});
