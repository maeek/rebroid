// Lifecycle calls against a real libvirtd container (test:///default over TCP).
// Run with `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { describeLifecycleContract } from '../testing/lifecycle-contract';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { startTestHosts, type TestHosts } from '../testing/test-hosts';
import { until } from '../testing/until';

const HOST = 'lifecycle-host';

describe('libvirt lifecycle against a libvirtd container', () => {
  let daemon: TestDaemon;
  let hosts: TestHosts;

  beforeAll(async () => {
    daemon = await startTestDaemon({ label: '11' });
    hosts = await startTestHosts(new Map([[HOST, daemon.transport()]]));
  }, 180_000);

  afterAll(async () => {
    await hosts?.stop();
    await daemon?.stop();
  });

  describeLifecycleContract('the adapter on a libvirtd container', () =>
    Promise.resolve({
      lifecycle: hosts.ports.machineLifecycle,
      inventory: hosts.ports.inventory,
      hostId: HOST,
      unknownHostId: 'no-such-host',
      defineMachine: (name: string) => daemon.defineDomain(name),
    }),
  );

  describe('adapter specifics', () => {
    it('reports ConnectionLost or HostUnavailable instead of hanging while the daemon is down, and recovers', async () => {
      const ref = {
        hostId: HOST,
        uuid: await daemon.defineDomain('lifecycle-outage'),
      };
      await daemon.pause();
      try {
        await until(
          'the host to be unreachable',
          () => hosts.host(HOST).state().state === 'unreachable',
        );
        await expect(
          hosts.ports.machineLifecycle.forceOff(ref),
        ).rejects.toMatchObject({
          kind: 'HostUnavailable',
        });
      } finally {
        await daemon.resume();
      }
      await hosts.connected(HOST);
    }, 120_000);
  });
});
