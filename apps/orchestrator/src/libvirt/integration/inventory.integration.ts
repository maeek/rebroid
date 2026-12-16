// Inventory reads against two real libvirtd containers acting as two hosts.
// Run with `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { Logger } from '@nestjs/common';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { HostState } from '../contracts/libvirt-host';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { LibvirtInventoryService } from '../inventory/libvirt-inventory.service';
import { HostKeyPins } from '../hosts/host-key-pins';
import { HostPrivateKeys } from '../hosts/host-private-keys';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { seedDaemon } from '../testing/daemon-seed';
import { describeInventoryContract } from '../testing/inventory-contract';
import { seedHosts } from '../testing/inventory-seed';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';

const LOCAL = 'local';
const REMOTE = 'remote-b';

const record = (id: string, kind: 'local' | 'ssh'): LibvirtHost => ({
  id,
  kind,
  name: id,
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
});

const until = async <T>(
  describeWait: string,
  read: () => T | undefined | false,
  timeoutMs = 60_000,
): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${describeWait}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

/** A registry with two hosts, each reaching its own daemon container. */
const startRegistry = async (daemons: Record<string, TestDaemon>) => {
  const records = [record(LOCAL, 'local'), record(REMOTE, 'ssh')];
  const registry = new LibvirtHostRegistry(
    { get: () => true } as never,
    {
      syncLocalHost: async () => records[0],
      list: async () => records.map((entry) => ({ ...entry })),
    } as never,
    {
      isEnabled: () => true,
      registerSupportSource: () => () => undefined,
      refreshSupport: () => undefined,
      subscribe: () => () => undefined,
    } as never,
    new HostConnectionHooks(),
    noHostMetrics as never,
    (host: LibvirtHost) => daemons[host.id].transport(),
    new HostPrivateKeys(),
    new HostKeyPins({} as never),
  );
  await registry.onApplicationBootstrap();
  const stateOf = (id: string) =>
    registry.list().find((host) => host.id === id)?.state as HostState;
  for (const id of [LOCAL, REMOTE]) {
    await until(
      `host ${id} to connect`,
      () => stateOf(id)?.state === 'connected',
    );
  }
  return { registry, stateOf };
};

describe('libvirt inventory against two libvirtd containers', () => {
  const daemons: Record<string, TestDaemon> = {};
  let registry: LibvirtHostRegistry;
  let stateOf: (id: string) => HostState;
  let inventory: LibvirtInventoryService;
  const hosts = seedHosts([LOCAL, REMOTE]);

  beforeAll(async () => {
    Logger.overrideLogger(false);
    [daemons[LOCAL], daemons[REMOTE]] = await Promise.all([
      startTestDaemon({ label: '07-a' }),
      startTestDaemon({ label: '07-b' }),
    ]);
    ({ registry, stateOf } = await startRegistry(daemons));
    inventory = new LibvirtInventoryService(registry);
    // The test driver forgets everything when its last connection closes, so
    // seed while the registry holds its connections.
    await Promise.all(hosts.map((host) => seedDaemon(daemons[host.id], host)));
  }, 180_000);

  afterAll(async () => {
    await registry?.onModuleDestroy();
    await Promise.all(Object.values(daemons).map((daemon) => daemon.stop()));
  });

  describeInventoryContract('the adapter on two libvirtd containers', () =>
    Promise.resolve({
      inventory,
      hosts,
      unknownHostId: 'no-such-host',
    }),
  );

  describe('adapter specifics', () => {
    it('lists the test driver machines the suite did not seed, as plain summaries', async () => {
      const machines = await inventory.listMachines(LOCAL);
      expect(machines.find(({ name }) => name === 'test')).toMatchObject({
        hostId: LOCAL,
        state: 'running',
        persistent: true,
      });
    });

    it('reports a transient machine as not persistent and a paused one as paused', async () => {
      const scratch = hosts[0].machines.find(({ persistent }) => !persistent);
      const detail = await inventory.getMachine({
        hostId: LOCAL,
        uuid: scratch?.uuid ?? '',
      });
      expect(detail).toMatchObject({
        persistent: false,
        state: 'paused',
        stateReason: 'user',
      });
    });

    it('keeps working on one host while the other is down, and recovers', async () => {
      await daemons[REMOTE].pause();
      try {
        await until(
          'the second host to be unreachable',
          () => stateOf(REMOTE).state === 'unreachable',
        );
        await expect(inventory.listMachines(REMOTE)).rejects.toMatchObject({
          kind: 'HostUnavailable',
        });
        await expect(inventory.listMachines(LOCAL)).resolves.not.toHaveLength(
          0,
        );
      } finally {
        await daemons[REMOTE].resume();
      }
      await until(
        'the second host to reconnect',
        () => stateOf(REMOTE).state === 'connected',
      );
      // The daemon restarted with a fresh test driver: only its default objects are back.
      const machines = await inventory.listMachines(REMOTE);
      expect(machines.map(({ name }) => name)).toEqual(['test']);
    }, 120_000);
  });
});
