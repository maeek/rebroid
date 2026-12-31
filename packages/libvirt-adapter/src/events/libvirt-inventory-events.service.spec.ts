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
  it('subscribes before the host is connected, then emits resynced', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();

    expect(host.connection.state.state).toBe('connected');
    expect(host.eventClient().domainEvents).toHaveBeenCalledTimes(6);
    expect(host.eventClient().networkEvents).toHaveBeenCalledTimes(1);
    expect(host.eventClient().storagePoolEvents).toHaveBeenCalledTimes(2);
    expect(changes).toEqual([{ hostId: 'a', kind: 'resynced' }]);
    await host.connection.stop();
  });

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

  it('keeps the order the events arrived in when a burst spans several subscriptions', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;
    const client = host.eventClient();
    const dom = fakeObject(1);

    // One burst, as from one socket read: the lifecycle subscription gets two
    // events, so its second one waits in the buffer while the others are read.
    client.emitDomain(DomainEventID.LIFECYCLE, {
      dom,
      event: DomainEventType.STARTED,
      detail: 0,
    });
    client.emitDomain(DomainEventID.METADATA_CHANGE, {
      dom,
      type: 1,
      nsuri: null,
    });
    client.emitDomain(DomainEventID.LIFECYCLE, {
      dom,
      event: DomainEventType.STOPPED,
      detail: 0,
    });
    client.emitNetwork(NetworkEventID.LIFECYCLE, {
      net: fakeObject(2),
      event: NetworkEventLifecycleType.STARTED,
      detail: 0,
    });
    await settle();

    expect(
      changes.map((change) =>
        'change' in change ? `${change.kind}:${change.change}` : change.kind,
      ),
    ).toEqual([
      'machine:started',
      'machine:config',
      'machine:stopped',
      'network:started',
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

  it('emits disconnected when the event connection drops, then resynced after the reconnect', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;

    host.eventClient().drop();
    await settle();
    expect(changes).toEqual([{ hostId: 'a', kind: 'disconnected' }]);

    await settle(1_000);
    expect(host.connection.state.state).toBe('connected');
    expect(changes).toEqual([
      { hostId: 'a', kind: 'disconnected' },
      { hostId: 'a', kind: 'resynced' },
    ]);
    const client = host.eventClient();
    client.emitDomain(DomainEventID.LIFECYCLE, {
      dom: fakeObject(3),
      event: DomainEventType.RESUMED,
      detail: 0,
    });
    await settle();
    expect(changes.at(-1)).toMatchObject({ change: 'resumed' });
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

  it('keeps hosts apart: changes carry their host and a drop is not shared', async () => {
    const { changes, addHost } = setup();
    const first = addHost('a');
    const second = addHost('b');
    first.connection.start();
    second.connection.start();
    await settle();
    changes.length = 0;

    first.eventClient().emitDomain(DomainEventID.LIFECYCLE, {
      dom: fakeObject(5),
      event: DomainEventType.STARTED,
      detail: 0,
    });
    second.eventClient().emitNetwork(NetworkEventID.LIFECYCLE, {
      net: fakeObject(6),
      event: NetworkEventLifecycleType.STARTED,
      detail: 0,
    });
    await settle();
    expect(changes.map(({ hostId }) => hostId)).toEqual(['a', 'b']);

    changes.length = 0;
    second.eventClient().drop();
    await settle();
    expect(changes).toEqual([{ hostId: 'b', kind: 'disconnected' }]);
    expect(first.connection.state.state).toBe('connected');
    await first.connection.stop();
    await second.connection.stop();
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

  it('connects to a host without a network and a storage driver', async () => {
    const { changes, addHost } = setup();
    const noDriver = async () => {
      throw libvirtError(ErrorNumber.ERR_NO_SUPPORT);
    };
    const client = new FakeEventClient();
    client.networkEvents.mockImplementation(noDriver);
    client.storagePoolEvents.mockImplementation(noDriver);
    const host = addHost('a', (transport) =>
      transport.enqueue(async () => client),
    );
    host.connection.start();
    await settle();
    expect(host.connection.state.state).toBe('connected');
    expect(client.subscriptions.size).toBe(6);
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

  it('emits disconnected when the host is stopped', async () => {
    const { changes, addHost } = setup();
    const host = addHost('a');
    host.connection.start();
    await settle();
    changes.length = 0;
    await host.connection.stop();
    expect(changes).toEqual([{ hostId: 'a', kind: 'disconnected' }]);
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
