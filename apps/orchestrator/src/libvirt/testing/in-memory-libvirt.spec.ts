import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import { freshHostSeed, InMemoryLibvirt } from './in-memory-libvirt';
import { describeInventoryContract } from './inventory-contract';
import {
  describeInventoryEventsContract,
  type InventoryEventActions,
} from './inventory-events.contract';
import { seedHosts } from './inventory-seed';
import { describeLifecycleContract } from './lifecycle-contract';

// The same suites that run against two libvirt daemons in the integration
// script, bound to the in-memory fake.
describeInventoryContract('the in-memory fake', async () => {
  const hosts = seedHosts(['h1', 'h2']);
  const fake = new InMemoryLibvirt(
    hosts.map((seed) => ({ id: seed.id, seed })),
  );
  return { inventory: fake.inventoryPort, hosts, unknownHostId: 'nope' };
});

describeLifecycleContract('the in-memory fake', async () => {
  const fake = new InMemoryLibvirt([
    { id: 'h1', seed: freshHostSeed('h1') },
    { id: 'h2', seed: freshHostSeed('h2') },
  ]);
  return {
    lifecycle: fake.lifecyclePort,
    inventory: fake.inventoryPort,
    hostId: 'h1',
    unknownHostId: 'nope',
    defineMachine: async (name) => fake.defineMachine('h1', { name }),
  };
});

const actionsFor = (
  fake: InMemoryLibvirt,
  hostId: HostId,
): InventoryEventActions => {
  const seed = freshHostSeed(hostId);
  return {
    machineUuid: async () => seed.machines[0].uuid,
    networkUuid: async () => seed.networks[0].uuid,
    poolUuid: async () => seed.pools[0].uuid,
    startMachine: async (uuid) => fake.startMachine(hostId, uuid),
    forceOffMachine: async (uuid) => fake.forceOffMachine(hostId, uuid),
    pauseMachine: async (uuid) => fake.pauseMachine(hostId, uuid),
    resumeMachine: async (uuid) => fake.resumeMachine(hostId, uuid),
    defineMachine: async (name) => fake.defineMachine(hostId, { name }),
    undefineMachine: async (uuid) => fake.undefineMachine(hostId, uuid),
    setMachineTitle: async (uuid, title) =>
      fake.setMachineTitle(hostId, uuid, title),
    startNetwork: async (uuid) => fake.startNetwork(hostId, uuid),
    stopNetwork: async (uuid) => fake.stopNetwork(hostId, uuid),
    startPool: async (uuid) => fake.startPool(hostId, uuid),
    stopPool: async (uuid) => fake.stopPool(hostId, uuid),
    refreshPool: async (uuid) => fake.refreshPool(hostId, uuid),
  };
};

describeInventoryEventsContract('the in-memory fake', async () => {
  const ids = ['host-a', 'host-b'] as const;
  const fake = new InMemoryLibvirt(
    ids.map((id) => ({ id, seed: freshHostSeed(id) })),
  );
  return {
    events: fake.eventsPort,
    hosts: [
      { hostId: ids[0], actions: actionsFor(fake, ids[0]) },
      { hostId: ids[1], actions: actionsFor(fake, ids[1]) },
    ],
    restart: async (hostId) => fake.restart(hostId),
    close: async () => undefined,
  };
});

describe('InMemoryLibvirt scripting', () => {
  const build = () =>
    new InMemoryLibvirt([
      { id: 'a', seed: freshHostSeed('a') },
      { id: 'b', seed: freshHostSeed('b') },
    ]);

  it('fails reads while a host is dropped and works again once restored', async () => {
    const fake = build();
    fake.drop('a');
    await expect(fake.inventoryPort.listMachines('a')).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
    await expect(fake.inventoryPort.listMachines('b')).resolves.toHaveLength(1);
    fake.restore('a');
    await expect(fake.inventoryPort.listMachines('a')).resolves.toHaveLength(1);
  });

  it('tells state listeners and event listeners about a drop and a restore', () => {
    const fake = build();
    const states: string[] = [];
    const changes: string[] = [];
    fake.hostsPort.subscribe((hostId, state) =>
      states.push(`${hostId}:${state.state}`),
    );
    fake.eventsPort.subscribe((change) =>
      changes.push(`${change.hostId}:${change.kind}`),
    );
    fake.drop('a');
    fake.restore('a');
    expect(states).toEqual(['a:unreachable', 'a:connected']);
    expect(changes).toEqual(['a:disconnected', 'a:resynced']);
  });

  it('injects a failure the given number of times, for one host or any', async () => {
    const fake = build();
    fake.failNext('listMachines', new LibvirtAdapterError('Timeout'), {
      hostId: 'a',
      times: 2,
    });
    await expect(fake.inventoryPort.listMachines('b')).resolves.toHaveLength(1);
    await expect(fake.inventoryPort.listMachines('a')).rejects.toMatchObject({
      kind: 'Timeout',
    });
    await expect(fake.inventoryPort.listMachines('a')).rejects.toMatchObject({
      kind: 'Timeout',
    });
    await expect(fake.inventoryPort.listMachines('a')).resolves.toHaveLength(1);
  });

  it('holds a call until released and counts the reads that reached a host', async () => {
    const fake = build();
    const release = fake.hold('listNetworks', 'a');
    let done = false;
    const read = fake.inventoryPort.listNetworks('a').then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    release();
    await read;
    expect(done).toBe(true);
    expect(fake.callCount('listNetworks', 'a')).toBe(1);
  });

  it('refuses a change that does not fit the state, like libvirt does', () => {
    const fake = build();
    const [machine] = freshHostSeed('a').machines;
    expect(() => fake.startMachine('a', machine.uuid)).toThrow(
      LibvirtAdapterError,
    );
  });

  it('removes a transient machine when it stops', async () => {
    const fake = build();
    const seed = freshHostSeed('a');
    seed.machines[0].persistent = false;
    fake.loadSeed(seed);
    const changes: string[] = [];
    fake.eventsPort.subscribe((change) => {
      if ('change' in change) changes.push(change.change);
    });
    fake.forceOffMachine('a', seed.machines[0].uuid);
    expect(changes).toEqual(['stopped', 'undefined']);
    await expect(fake.inventoryPort.listMachines('a')).resolves.toEqual([]);
  });

  describe('lifecycle scripting', () => {
    it('accepts a shutdown request a guest ignores and leaves the machine running', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      fake.ignoreShutdownRequests('a', machine.uuid);
      await fake.lifecyclePort.shutdown({ hostId: 'a', uuid: machine.uuid });
      await expect(
        fake.inventoryPort.getMachine({ hostId: 'a', uuid: machine.uuid }),
      ).resolves.toMatchObject({ state: 'running' });
    });

    it('sends the events an action causes, and none for autostart', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      const ref = { hostId: 'a', uuid: machine.uuid };
      const changes: string[] = [];
      fake.eventsPort.subscribe((change) => {
        if ('change' in change) changes.push(change.change);
      });
      await fake.lifecyclePort.pause(ref);
      await fake.lifecyclePort.resume(ref);
      await fake.lifecyclePort.setAutostart(ref, true);
      await fake.lifecyclePort.forceOff(ref);
      await fake.lifecyclePort.start(ref);
      expect(changes).toEqual(['paused', 'resumed', 'stopped', 'started']);
    });

    it('fails a lifecycle call the test names, and holds one until released', async () => {
      const fake = build();
      const [machine] = freshHostSeed('a').machines;
      const ref = { hostId: 'a', uuid: machine.uuid };
      fake.failNext('pause', new LibvirtAdapterError('Timeout'));
      await expect(fake.lifecyclePort.pause(ref)).rejects.toMatchObject({
        kind: 'Timeout',
      });
      const release = fake.hold('reboot', 'a');
      let done = false;
      const reboot = fake.lifecyclePort.reboot(ref).then(() => {
        done = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(done).toBe(false);
      release();
      await reboot;
      expect(fake.callCount('reboot', 'a')).toBe(1);
    });

    it('removes a transient machine that is shut down', async () => {
      const fake = build();
      const seed = freshHostSeed('a');
      seed.machines[0].persistent = false;
      fake.loadSeed(seed);
      await fake.lifecyclePort.shutdown({
        hostId: 'a',
        uuid: seed.machines[0].uuid,
      });
      await expect(fake.inventoryPort.listMachines('a')).resolves.toEqual([]);
    });
  });
});
