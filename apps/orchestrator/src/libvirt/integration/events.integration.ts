// Inventory change events against two libvirtd containers acting as two hosts
// (test:///default over TCP). Run it with `pnpm test:libvirt-adapter`.
import { Logger } from '@nestjs/common';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { HostId } from '../contracts/libvirt-host';
import { LibvirtInventoryEvents } from '../events/libvirt-inventory-events.service';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { HostKeyPins } from '../hosts/host-key-pins';
import { HostPrivateKeys } from '../hosts/host-private-keys';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import {
  describeInventoryEventsContract,
  type InventoryEventsContractHarness,
} from '../testing/inventory-events.contract';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { virshEventActions } from '../testing/virsh-event-actions';

const hostRecord = (id: HostId): LibvirtHost => ({
  id,
  kind: 'ssh',
  name: id,
  enabled: true,
  poolSize: 1,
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

// The ticket's daemons are two containers, one per host.
describeInventoryEventsContract(
  'two libvirtd containers',
  async (): Promise<InventoryEventsContractHarness> => {
    Logger.overrideLogger(false);
    const daemons = new Map<HostId, TestDaemon>();
    const records = (['host-a', 'host-b'] as const).map(hostRecord);
    try {
      for (const record of records) {
        daemons.set(record.id, await startTestDaemon({ label: '08' }));
      }
      const hooks = new HostConnectionHooks();
      const events = new LibvirtInventoryEvents(hooks);
      const registry = new LibvirtHostRegistry(
        { get: () => true } as never,
        {
          syncLocalHost: async () => records[0],
          list: async () => records.map((record) => ({ ...record })),
        } as never,
        {
          isEnabled: () => true,
          registerSupportSource: () => () => undefined,
          refreshSupport: () => undefined,
          subscribe: () => () => undefined,
        } as never,
        hooks,
        noHostMetrics as never,
        (record: LibvirtHost) => daemons.get(record.id)!.transport(),
        new HostPrivateKeys(),
        new HostKeyPins({} as never),
      );
      const resynced = new Set<HostId>();
      events.subscribe((change) => {
        if (change.kind === 'resynced') resynced.add(change.hostId);
      });
      await registry.onApplicationBootstrap();
      await until('both hosts to resync', () => resynced.size === 2);
      const host = (id: HostId) => ({
        hostId: id,
        actions: virshEventActions(daemons.get(id)!),
      });
      return {
        events,
        hosts: [host('host-a'), host('host-b')],
        restart: (hostId) => daemons.get(hostId)!.restart(),
        close: async () => {
          await registry.onModuleDestroy();
          await Promise.all(
            [...daemons.values()].map((daemon) => daemon.stop()),
          );
        },
      };
    } catch (error) {
      await Promise.all([...daemons.values()].map((daemon) => daemon.stop()));
      throw error;
    }
  },
);
