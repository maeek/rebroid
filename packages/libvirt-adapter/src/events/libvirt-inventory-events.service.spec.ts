import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ConnectDomainEventAgentLifecycleState,
  DomainEventID,
  DomainEventType,
  ErrorNumber,
  NetworkEventID,
  NetworkEventLifecycleType,
  StoragePoolEventID,
  StoragePoolEventLifecycleType,
} from '@rebroid/libvirt-rpc';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { LibvirtHostConnection } from '../connection/host-connection';
import { noHostMetrics } from '../connection/host-metrics';
import type { InventoryChange } from '../contracts/libvirt-inventory-events.port';
import {
  FakeEventClient,
  fakeObject,
  openEventClients,
} from '../testing/fake-event-client';
import { FakeTransport, libvirtError } from '../testing/fake-libvirt';
import { LibvirtInventoryEvents } from './libvirt-inventory-events.service';

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

interface Host {
  connection: LibvirtHostConnection;
  clients: FakeEventClient[];
  transport: FakeTransport;
  /** The event connection of the current session. */
  eventClient: () => FakeEventClient;
}

const setup = (bufferSize?: number) => {
  const hooks = new HostConnectionHooks();
  const events = new LibvirtInventoryEvents(hooks);
  events.bufferSize = bufferSize;
  const changes: InventoryChange[] = [];
  events.subscribe((change) => changes.push(change));
  const addHost = (
    id: string,
    prepare?: (transport: FakeTransport) => void,
  ): Host => {
    const transport = new FakeTransport();
    prepare?.(transport);
    const clients = openEventClients(transport);
    const connection = new LibvirtHostConnection(id, {
      transport,
      hooks,
      metrics: noHostMetrics,
      random: () => 0.5,
    });
    return {
      connection,
      clients,
      transport,
      eventClient: () => {
        const live = clients.filter(
          (client) => !client.isClosed && client.subscriptions.size > 0,
        );
        return live[live.length - 1]!;
      },
    };
  };
  return { events, changes, addHost };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setImmediate'] });
});

describe('LibvirtInventoryEvents', () => {
  it('maps every event kind to a change with the object UUID', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;
    const client = host.eventClient();
    const dom = fakeObject(0xab);
    const net = fakeObject(0xcd);
    const pool = fakeObject(0xef);

    client.emitDomain(DomainEventID.LIFECYCLE, {
      dom,
      event: DomainEventType.STARTED,
      detail: 0,
    });
    client.emitDomain(DomainEventID.REBOOT, { dom });
    client.emitDomain(DomainEventID.DEVICE_ADDED, {
      dom,
      devAlias: 'net0',
    });
    client.emitDomain(DomainEventID.DEVICE_REMOVED, { dom, devAlias: 'net0' });
    client.emitDomain(DomainEventID.METADATA_CHANGE, {
      dom,
      type: 1,
      nsuri: null,
    });
    client.emitDomain(DomainEventID.AGENT_LIFECYCLE, {
      dom,
      state: ConnectDomainEventAgentLifecycleState.CONNECTED,
      reason: 1,
    });
    client.emitNetwork(NetworkEventID.LIFECYCLE, {
      net,
      event: NetworkEventLifecycleType.STOPPED,
      detail: 0,
    });
    client.emitPool(StoragePoolEventID.LIFECYCLE, {
      pool,
      event: StoragePoolEventLifecycleType.DEFINED,
      detail: 0,
    });
    client.emitPool(StoragePoolEventID.REFRESH, { pool });
    await settle();

    const machine = 'abababab-abab-abab-abab-abababababab';
    expect(changes).toEqual([
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'started' },
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'config' },
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'config' },
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'config' },
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'config' },
      { hostId: 'a', kind: 'machine', uuid: machine, change: 'config' },
      {
        hostId: 'a',
        kind: 'network',
        uuid: 'cdcdcdcd-cdcd-cdcd-cdcd-cdcdcdcdcdcd',
        change: 'stopped',
      },
      {
        hostId: 'a',
        kind: 'storage-pool',
        uuid: 'efefefef-efef-efef-efef-efefefefefef',
        change: 'defined',
      },
      {
        hostId: 'a',
        kind: 'storage-pool',
        uuid: 'efefefef-efef-efef-efef-efefefefefef',
        change: 'config',
      },
    ]);
    await host.connection.stop();
  });

  it('skips events it has no mapping for and keeps going', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;
    const client = host.eventClient();
    const dom = fakeObject(1);

    client.emitDomain(DomainEventID.LIFECYCLE, { dom, event: 99, detail: 0 });
    client.emitDomain(DomainEventID.AGENT_LIFECYCLE, {
      dom,
      state: 99,
      reason: 0,
    });
    client.emitNetwork(NetworkEventID.LIFECYCLE, {
      net: fakeObject(2),
      event: 99,
      detail: 0,
    });
    client.emitDomain(DomainEventID.LIFECYCLE, {
      dom,
      event: DomainEventType.STOPPED,
      detail: 0,
    });
    await settle();

    expect(changes).toEqual([
      expect.objectContaining({ kind: 'machine', change: 'stopped' }),
    ]);
    await host.connection.stop();
  });

  it('treats a buffer overflow like a reconnect', async () => {
    const { changes, addHost } = setup(2);
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;
    const client = host.eventClient();
    const dom = fakeObject(4);

    // The pump drains one event per turn, so emit faster than it can read.
    for (let index = 0; index < 5; index += 1) {
      client.emitDomain(DomainEventID.LIFECYCLE, {
        dom,
        event: DomainEventType.SUSPENDED,
        detail: 0,
      });
    }
    await settle();

    expect(client.isClosed).toBe(true);
    expect(changes.at(-1)).toEqual({ hostId: 'a', kind: 'disconnected' });

    await settle(1_000);
    expect(host.connection.state.state).toBe('connected');
    expect(changes.at(-1)).toEqual({ hostId: 'a', kind: 'resynced' });
    expect(host.eventClient()).not.toBe(client);
    await host.connection.stop();
  });

  it('fails the connect attempt when a subscription is refused, and tries again', async () => {
    const { changes, addHost } = setup();
    const refusing = new FakeEventClient();
    refusing.refused.add(NetworkEventID.LIFECYCLE);
    const host = addHost('a', (transport) =>
      transport.enqueue(async () => refusing),
    );
    host.connection.start();
    await settle();
    expect(host.connection.state.state).toBe('unreachable');
    expect(changes).toEqual([]);
    expect(refusing.isClosed).toBe(true);

    await settle(5_000);
    expect(host.connection.state.state).toBe('connected');
    expect(changes).toEqual([{ hostId: 'a', kind: 'resynced' }]);
    await host.connection.stop();
  });

  it('does not connect to a host that cannot report machines', async () => {
    const { addHost } = setup();
    const client = new FakeEventClient();
    client.domainEvents.mockImplementation(async () => {
      throw libvirtError(ErrorNumber.ERR_NO_SUPPORT);
    });
    const host = addHost('a', (transport) =>
      transport.enqueue(async () => client),
    );
    host.connection.start();
    await settle();
    expect(host.connection.state.state).toBe('unreachable');
    await host.connection.stop();
  });

  it('keeps notifying the others when a listener throws', async () => {
    const { events, changes, addHost } = setup();
    events.subscribe(() => {
      throw new Error('listener bug');
    });
    const host = addHost('a');
    host.connection.start();
    await settle();
    expect(changes).toEqual([{ hostId: 'a', kind: 'resynced' }]);
    await host.connection.stop();
  });
});
