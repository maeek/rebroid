// Adapter integration suite: the libvirt host registry and connections against
// a real libvirtd in a container (test:///default over TCP). Run it with
// `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { HostState } from '../contracts/libvirt-host';
import { HostKeyPins } from '../hosts/host-key-pins';
import { HostPrivateKeys } from '../hosts/host-private-keys';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { TcpTestTransport } from '../testing/tcp-test-transport';

const record: LibvirtHost = {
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
};

const until = async <T>(
  describe: string,
  read: () => T | undefined | false,
  timeoutMs = 60_000,
): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${describe}.`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

describe('libvirt hosts against a libvirtd container', () => {
  let daemon: TestDaemon;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    daemon = await startTestDaemon();
  });

  afterAll(async () => {
    await daemon?.stop();
  });

  const setup = (featureOn = true, transport = () => daemon.transport()) => {
    const featureSubscribers = new Set<() => void>();
    let on = featureOn;
    const registry = new LibvirtHostRegistry(
      { get: () => true } as never,
      {
        syncLocalHost: async () => record,
        list: async () => [{ ...record }],
      } as never,
      {
        isEnabled: () => on,
        registerSupportSource: () => () => undefined,
        refreshSupport: () => undefined,
        subscribe: (subscriber: () => void) => {
          featureSubscribers.add(subscriber);
          return () => featureSubscribers.delete(subscriber);
        },
      } as never,
      new HostConnectionHooks(),
      noHostMetrics as never,
      transport,
      new HostPrivateKeys(),
      new HostKeyPins({} as never),
    );
    return {
      registry,
      setFeature: (value: boolean) => {
        on = value;
        featureSubscribers.forEach((subscriber) => subscriber());
      },
      state: () => registry.list()[0]?.state as HostState,
    };
  };

  it('connects as a host and reads its details', async () => {
    const { registry, state } = setup();
    await registry.onApplicationBootstrap();
    try {
      const connected = await until('the host to connect', () => {
        const current = state();
        return current.state === 'connected' && current;
      });
      expect(connected).toMatchObject({
        state: 'connected',
        info: { libvirtVersion: '12.10.0', kvm: false },
      });
      expect(
        (connected as Extract<HostState, { state: 'connected' }>).info.hostname,
      ).not.toBe('');
    } finally {
      await registry.onModuleDestroy();
    }
  });

  it('runs calls through the pool and maps a missing machine to NotFound', async () => {
    const { registry, state } = setup();
    await registry.onApplicationBootstrap();
    try {
      await until('the host to connect', () => state().state === 'connected');
      const domains = await registry.call(
        'local',
        { procedure: 'connectListAllDomains', kind: 'read' },
        (client, signal) =>
          client.connectListAllDomains(
            { needResults: 1, flags: 0 },
            { signal },
          ),
      );
      expect(domains.domains.map(({ name }) => name)).toEqual(['test']);

      await expect(
        registry.call(
          'local',
          { procedure: 'domainLookupByUuid', kind: 'read' },
          (client, signal) =>
            client.domainLookupByUuid(
              { uuid: new Uint8Array(randomBytes(16)) },
              { signal },
            ),
        ),
      ).rejects.toMatchObject({
        kind: 'NotFound',
        message: expect.not.stringContaining('uuid'),
      });
    } finally {
      await registry.onModuleDestroy();
    }
  });

  it('keeps more calls in flight than one connection allows and finishes them all', async () => {
    const { registry, state } = setup();
    await registry.onApplicationBootstrap();
    try {
      await until('the host to connect', () => state().state === 'connected');
      const perClient = new Map<LibvirtClient, number>();
      let peak = 0;
      let running = 0;
      const results = await Promise.all(
        Array.from({ length: 60 }, () =>
          registry.call(
            'local',
            { procedure: 'connectGetHostname', kind: 'read' },
            async (client, signal) => {
              running += 1;
              peak = Math.max(peak, running);
              perClient.set(client, (perClient.get(client) ?? 0) + 1);
              try {
                return await client.connectGetHostname({ signal });
              } finally {
                running -= 1;
              }
            },
          ),
        ),
      );
      expect(results).toHaveLength(60);
      // Three call connections of four calls each at most.
      expect(peak).toBeLessThanOrEqual(12);
      expect(perClient.size).toBe(3);
    } finally {
      await registry.onModuleDestroy();
    }
  });

  it('closes its connections and refuses calls when the feature is turned off, and connects again when it is on', async () => {
    const { registry, state, setFeature } = setup();
    await registry.onApplicationBootstrap();
    try {
      await until('the host to connect', () => state().state === 'connected');
      setFeature(false);
      await until('the host to disable', () => state().state === 'disabled');
      await expect(
        registry.call(
          'local',
          { procedure: 'connectGetHostname', kind: 'read' },
          (client) => client.connectGetHostname(),
        ),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });

      setFeature(true);
      await until('the host to reconnect', () => state().state === 'connected');
    } finally {
      await registry.onModuleDestroy();
    }
  });

  it('reconnects by itself after the daemon restarts and runs the connection hooks again', async () => {
    const { registry, state } = setup();
    const events: string[] = [];
    const hooks = (registry as unknown as { hooks: HostConnectionHooks }).hooks;
    hooks.add({
      subscribe: async () => void events.push('subscribe'),
      connected: () => void events.push('connected'),
      disconnected: (_hostId, cause) =>
        void events.push(`disconnected:${cause}`),
    });
    await registry.onApplicationBootstrap();
    try {
      await until('the host to connect', () => state().state === 'connected');
      const states: string[] = [];
      registry.subscribe((_hostId, next) => states.push(next.state));

      await daemon.restart();
      await until('the host to notice the restart', () =>
        states.includes('unreachable'),
      );
      await until('the host to reconnect', () => state().state === 'connected');

      expect(events).toEqual([
        'subscribe',
        'connected',
        'disconnected:lost',
        'subscribe',
        'connected',
      ]);
      await expect(
        registry.call(
          'local',
          { procedure: 'connectGetHostname', kind: 'read' },
          (client) => client.connectGetHostname(),
        ),
      ).resolves.toBeDefined();
    } finally {
      await registry.onModuleDestroy();
    }
  }, 120_000);

  it('puts a host below the version floor into unsupported and never uses it', async () => {
    // The test driver reports its own version as the hypervisor's, far below QEMU 6.2.
    const { registry, state } = setup(
      true,
      () =>
        new TcpTestTransport(
          { host: '127.0.0.1', port: daemon.port },
          'test:///default',
          { libvirt: 8_000_000, hypervisor: 6_002_000 },
        ),
    );
    await registry.onApplicationBootstrap();
    try {
      const unsupported = await until('the host to be unsupported', () => {
        const current = state();
        return current.state === 'unsupported' && current;
      });
      expect(unsupported).toMatchObject({
        reason: { code: 'version-unsupported' },
      });
      await expect(
        registry.call(
          'local',
          { procedure: 'connectGetHostname', kind: 'read' },
          (client) => client.connectGetHostname(),
        ),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
    } finally {
      await registry.onModuleDestroy();
    }
  });

  it('shows an unreachable host while the daemon is down and recovers when it comes back', async () => {
    const { registry, state } = setup();
    await registry.onApplicationBootstrap();
    try {
      await until('the host to connect', () => state().state === 'connected');
      await daemon.pause();
      const down = await until('the host to be unreachable', () => {
        const current = state();
        return current.state === 'unreachable' && current;
      });
      expect(down).toMatchObject({ reason: { code: expect.any(String) } });
      await daemon.resume();
      await until('the host to reconnect', () => state().state === 'connected');
    } finally {
      await registry.onModuleDestroy();
    }
  }, 120_000);
});
