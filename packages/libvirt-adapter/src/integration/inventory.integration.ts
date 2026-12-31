// Inventory reads against two real libvirtd containers acting as two hosts.
// Run with `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { LibvirtInventoryPort } from '../contracts/libvirt-inventory.port';
import { seedDaemon } from '../testing/daemon-seed';
import { describeInventoryContract } from '../testing/inventory-contract';
import { seedHosts } from '../testing/inventory-seed';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { startTestHosts, type TestHosts } from '../testing/test-hosts';
import { until } from '../testing/until';

const LOCAL = 'local';
const REMOTE = 'remote-b';

describe('libvirt inventory against two libvirtd containers', () => {
  const daemons: Record<string, TestDaemon> = {};
  let adapters: TestHosts;
  let inventory: LibvirtInventoryPort;
  const hosts = seedHosts([LOCAL, REMOTE]);

  beforeAll(async () => {
    [daemons[LOCAL], daemons[REMOTE]] = await Promise.all([
      startTestDaemon({ label: '07-a' }),
      startTestDaemon({ label: '07-b' }),
    ]);
    adapters = await startTestHosts(
      new Map([LOCAL, REMOTE].map((id) => [id, daemons[id].transport()])),
    );
    inventory = adapters.ports.inventory;
    // The test driver forgets everything when its last connection closes, so
    // seed while the adapters hold their connections.
    await Promise.all(hosts.map((host) => seedDaemon(daemons[host.id], host)));
  }, 180_000);

  afterAll(async () => {
    await adapters?.stop();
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
    it('lists the test driver machines the suite did not seed', async () => {
      const { machines } = await inventory.readHostSnapshot(LOCAL);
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
          () => adapters.host(REMOTE).state().state === 'unreachable',
        );
        await expect(inventory.readHostSnapshot(REMOTE)).rejects.toMatchObject({
          kind: 'HostUnavailable',
        });
        await expect(inventory.readHostSnapshot(LOCAL)).resolves.toBeDefined();
      } finally {
        await daemons[REMOTE].resume();
      }
      await adapters.connected(REMOTE);
      // The daemon restarted with a fresh test driver: only its default objects are back.
      const { machines } = await inventory.readHostSnapshot(REMOTE);
      expect(machines.map(({ name }) => name)).toEqual(['test']);
    }, 120_000);
  });
});
