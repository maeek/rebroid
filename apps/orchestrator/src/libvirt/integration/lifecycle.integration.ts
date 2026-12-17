// Lifecycle calls against a real libvirtd container (test:///default over TCP).
// Run with `pnpm test:libvirt-adapter`; it is not part of `pnpm test`.
import { Logger } from '@nestjs/common';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { HostState } from '../contracts/libvirt-host';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { HostKeyPins } from '../hosts/host-key-pins';
import { HostPrivateKeys } from '../hosts/host-private-keys';
import { LibvirtInventoryService } from '../inventory/libvirt-inventory.service';
import { LibvirtMachineLifecycleService } from '../lifecycle/libvirt-machine-lifecycle.service';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { describeLifecycleContract } from '../testing/lifecycle-contract';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';

const HOST = 'lifecycle-host';

const record: LibvirtHost = {
  id: HOST,
  kind: 'ssh',
  name: HOST,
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

const until = async (
  describeWait: string,
  done: () => boolean,
  timeoutMs = 60_000,
) => {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${describeWait}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

describe('libvirt lifecycle against a libvirtd container', () => {
  let daemon: TestDaemon;
  let registry: LibvirtHostRegistry;
  let lifecycle: LibvirtMachineLifecycleService;
  let inventory: LibvirtInventoryService;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    daemon = await startTestDaemon({ label: '11' });
    registry = new LibvirtHostRegistry(
      { get: () => true } as never,
      {
        syncLocalHost: async () => record,
        list: async () => [{ ...record }],
      } as never,
      {
        isEnabled: () => true,
        registerSupportSource: () => () => undefined,
        refreshSupport: () => undefined,
        subscribe: () => () => undefined,
      } as never,
      new HostConnectionHooks(),
      noHostMetrics as never,
      () => daemon.transport(),
      new HostPrivateKeys(),
      new HostKeyPins({} as never),
    );
    await registry.onApplicationBootstrap();
    await until(
      'the host to connect',
      () =>
        (registry.list().find(({ id }) => id === HOST)?.state as HostState)
          ?.state === 'connected',
    );
    lifecycle = new LibvirtMachineLifecycleService(registry);
    inventory = new LibvirtInventoryService(registry);
  }, 180_000);

  afterAll(async () => {
    await registry?.onModuleDestroy();
    await daemon?.stop();
  });

  describeLifecycleContract('the adapter on a libvirtd container', () =>
    Promise.resolve({
      lifecycle,
      inventory,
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
          () =>
            (registry.list().find(({ id }) => id === HOST)?.state as HostState)
              ?.state === 'unreachable',
        );
        await expect(lifecycle.forceOff(ref)).rejects.toMatchObject({
          kind: 'HostUnavailable',
        });
      } finally {
        await daemon.resume();
      }
      await until(
        'the host to reconnect',
        () =>
          (registry.list().find(({ id }) => id === HOST)?.state as HostState)
            ?.state === 'connected',
      );
    }, 120_000);
  });
});
