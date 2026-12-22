// Inventory change events against two libvirtd containers acting as two hosts
// (test:///default over TCP). Run it with `pnpm test:libvirt-adapter`.
import type { HostId } from '../contracts/libvirt-host';
import type { InventoryChange } from '../contracts/libvirt-inventory-events.port';
import {
  describeInventoryEventsContract,
  type InventoryEventsContractHarness,
} from '../testing/inventory-events.contract';
import { startTestDaemon, type TestDaemon } from '../testing/test-daemon';
import { createTestHosts } from '../testing/test-hosts';
import { until } from '../testing/until';
import { virshEventActions } from '../testing/virsh-event-actions';

const HOSTS = ['host-a', 'host-b'] as const;

// Two daemon containers, one per host.
describeInventoryEventsContract(
  'two libvirtd containers',
  async (): Promise<InventoryEventsContractHarness> => {
    const daemons = new Map<HostId, TestDaemon>();
    const stopDaemons = async () => {
      await Promise.all([...daemons.values()].map((daemon) => daemon.stop()));
    };
    try {
      for (const id of HOSTS) {
        daemons.set(id, await startTestDaemon({ label: '08' }));
      }
      const hosts = createTestHosts(
        new Map([...daemons].map(([id, daemon]) => [id, daemon.transport()])),
      );
      const events = {
        subscribe(listener: (change: InventoryChange) => void) {
          const stops = HOSTS.map((id) =>
            hosts.host(id).subscribe((event) => {
              if (event.type === 'change') listener(event.change);
            }),
          );
          return () => stops.forEach((stop) => stop());
        },
      };
      const resynced = new Set<HostId>();
      events.subscribe((change) => {
        if (change.kind === 'resynced') resynced.add(change.hostId);
      });
      for (const id of HOSTS) hosts.host(id).start();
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
          await hosts.stop();
          await stopDaemons();
        },
      };
    } catch (error) {
      await stopDaemons();
      throw error;
    }
  },
);
