import { ForbiddenException } from '@nestjs/common';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import type { Caller } from '../scope/caller';
import {
  InventoryReadModel,
  objectDebounceMs,
} from './inventory-read-model.service';
import type { InventoryReadEvent } from './inventory-read-types';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const ci = seedB.machines[0];
const images = seedA.pools[0];

const admin: Caller = { userId: 'admin', scope: 'all' };
const alice: Caller = { userId: 'alice', scope: 'owner' };
const bob: Caller = { userId: 'bob', scope: 'owner' };

interface Options {
  connected?: boolean;
  owners?: Record<string, string>;
}

const setup = async ({ connected = true, owners = {} }: Options = {}) => {
  const fake = new InMemoryLibvirt([
    { id: 'a', seed: seedA, connected },
    { id: 'b', seed: seedB, connected },
  ]);
  const model = new InventoryReadModel(
    fake.hostsPort,
    fake.inventoryPort,
    fake.eventsPort,
    {
      ownerOf: ({ hostId, uuid }: MachineRef) =>
        owners[`${hostId}/${uuid}`] ?? null,
    },
  );
  const events: InventoryReadEvent[] = [];
  model.subscribe((event) => events.push(event));
  model.onModuleInit();
  await settle();
  return { fake, model, events };
};

const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const names = (machines: { name: string }[]) =>
  machines.map(({ name }) => name).sort();

describe('InventoryReadModel', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    jest.setSystemTime(new Date('2026-12-16T10:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('drops a host that was unreachable and then removed, with its machines', async () => {
    const { fake, model, events } = await setup();
    fake.drop('b');
    await settle();
    expect(
      model.listMachines(admin).machines.map(({ hostId }) => hostId),
    ).toContain('b');
    events.length = 0;

    fake.deleteHost('b');
    await settle();

    expect(
      model.listMachines(admin).machines.some(({ hostId }) => hostId === 'b'),
    ).toBe(false);
    const kinds = events.map(({ kind }) => kind);
    expect(new Set(kinds.slice(0, -1))).toEqual(new Set(['machine-removed']));
    expect(kinds.at(-1)).toBe('host');
  });

  it('reads a full resync as one host snapshot', async () => {
    const fake = new InMemoryLibvirt([{ id: 'a', seed: seedA }]);
    const port = fake.inventoryPort;
    const snapshots: string[] = [];
    const model = new InventoryReadModel(
      fake.hostsPort,
      {
        ...port,
        readHostSnapshot: (hostId, signal) => {
          snapshots.push(hostId);
          return port.readHostSnapshot(hostId, signal);
        },
      } as typeof port,
      fake.eventsPort,
      { ownerOf: () => null },
    );
    model.onModuleInit();
    await settle();

    expect(snapshots).toEqual(['a']);
    model.onModuleDestroy();
  });

  describe('before the first connect, while connected and stale', () => {
    it('says a host is not available yet rather than showing an empty list as fact', async () => {
      const { model } = await setup({ connected: false });

      const { hosts, machines } = model.listMachines(admin);

      expect(machines).toEqual([]);
      expect(hosts).toEqual([
        expect.objectContaining({
          hostId: 'a',
          state: 'connecting',
          available: false,
          stale: false,
          refreshedAt: null,
        }),
        expect.objectContaining({ hostId: 'b', available: false }),
      ]);
      expect(model.listNetworks(admin, 'a').networks).toEqual([]);
      expect(model.listNetworks(admin, 'a').host.available).toBe(false);
    });

    it('builds a host in full when it resyncs and reports it fresh', async () => {
      const { fake, model, events } = await setup({ connected: false });

      fake.connect('a');
      await settle();

      const { hosts, machines } = model.listMachines(admin);
      expect(names(machines)).toEqual(['a-db', 'a-scratch', 'a-web']);
      expect(hosts[0]).toMatchObject({
        hostId: 'a',
        state: 'connected',
        available: true,
        stale: false,
        refreshedAt: new Date('2026-12-16T10:00:00.000Z'),
      });
      expect(hosts[1]).toMatchObject({ hostId: 'b', available: false });
      expect(model.listStoragePools(admin, 'a').pools).toHaveLength(2);
      expect(events.map(({ kind }) => kind)).toContain('host-machines');
    });

    it('builds hosts that were already connected when it starts', async () => {
      const { model } = await setup();

      expect(model.listMachines(admin).machines).toHaveLength(5);
    });

    it('keeps the last known inventory, marked stale, while a host is down, and refreshes it on restore', async () => {
      const { fake, model, events } = await setup();
      const builtAt = model.listMachines(admin).hosts[0].refreshedAt;

      await wait(5_000);
      fake.drop('a');
      fake.changeMachineQuietly('a', web.uuid, (machine) => {
        machine.state = 'shutoff';
      });
      await settle();

      let { hosts, machines } = model.listMachines(admin);
      expect(hosts[0]).toMatchObject({
        state: 'unreachable',
        available: true,
        stale: true,
        refreshedAt: builtAt,
      });
      expect(machines.find(({ uuid }) => uuid === web.uuid)?.state).toBe(
        'running',
      );
      expect(model.listNetworks(admin, 'a').networks).toHaveLength(2);
      expect(model.listNetworks(admin, 'a').host.stale).toBe(true);
      expect(events).toContainEqual({
        kind: 'host',
        host: expect.objectContaining({ hostId: 'a', stale: true }),
      });

      fake.restore('a');
      await settle();

      ({ hosts, machines } = model.listMachines(admin));
      expect(hosts[0]).toMatchObject({
        state: 'connected',
        stale: false,
        refreshedAt: new Date('2026-12-16T10:00:05.000Z'),
      });
      expect(machines.find(({ uuid }) => uuid === web.uuid)?.state).toBe(
        'shutoff',
      );
    });

    it('keeps a host that stays up working while another is down', async () => {
      const { fake, model } = await setup();

      fake.drop('a');
      await settle();
      fake.startMachine('b', seedB.machines[1].uuid);
      await wait(objectDebounceMs);

      const { hosts, machines } = model.listMachines(admin);
      expect(hosts.map(({ hostId, stale }) => [hostId, stale])).toEqual([
        ['a', true],
        ['b', false],
      ]);
      expect(names(machines)).toEqual([
        'a-db',
        'a-scratch',
        'a-web',
        'b-archive',
        'b-ci',
      ]);
      expect(
        machines.find(({ uuid }) => uuid === seedB.machines[1].uuid)?.state,
      ).toBe('running');
    });

    it('retries a build that failed, with backoff, and stays unavailable meanwhile', async () => {
      const { fake, model } = await setup({ connected: false });
      fake.failNext('listMachines', new LibvirtAdapterError('Timeout'), {
        hostId: 'a',
      });

      fake.connect('a');
      await settle();
      expect(model.listMachines(admin).hosts[0].available).toBe(false);

      await wait(1_000);

      expect(model.listMachines(admin).hosts[0]).toMatchObject({
        available: true,
        stale: false,
      });
    });

    it('drops a host’s inventory when the host is disabled', async () => {
      const { fake, model } = await setup();

      fake.disable('a');
      await settle();

      expect(model.listMachines(admin).hosts[0]).toMatchObject({
        state: 'disabled',
        available: false,
      });
      expect(names(model.listMachines(admin).machines)).toEqual([
        'b-archive',
        'b-ci',
      ]);
    });
  });

  describe('event patching and debounce', () => {
    it('re-reads a changed machine after the debounce and sends it', async () => {
      const { fake, model, events } = await setup();
      events.length = 0;

      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs - 1);
      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('shutoff');

      await wait(1);

      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('running');
      expect(events).toEqual([
        {
          kind: 'machine',
          machine: expect.objectContaining({ uuid: db.uuid, state: 'running' }),
        },
      ]);
    });

    it('keeps a fresh read when an older read of the same machine finishes later', async () => {
      const fake = new InMemoryLibvirt([
        { id: 'a', seed: seedA, connected: true },
      ]);
      const port = fake.inventoryPort;
      const releases: (() => void)[] = [];
      let hold = false;
      const model = new InventoryReadModel(
        fake.hostsPort,
        new Proxy(port, {
          get: (target, key) => {
            if (key !== 'getMachine') {
              const member: unknown = Reflect.get(target, key, target);
              return typeof member === 'function'
                ? member.bind(target)
                : member;
            }
            return async (ref: MachineRef, signal?: AbortSignal) => {
              const detail = await target.getMachine(ref, signal);
              if (!hold) return detail;
              await new Promise<void>((resolve) => releases.push(resolve));
              return detail;
            };
          },
        }),
        fake.eventsPort,
        { ownerOf: () => null },
      );
      model.onModuleInit();
      await settle();

      hold = true;
      const stale = model.readFresh({ hostId: 'a', uuid: db.uuid });
      await settle();
      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs);
      await settle();
      expect(releases).toHaveLength(2);

      releases[1]();
      await settle();
      releases[0]();
      await stale;
      await settle();

      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('running');
      model.onModuleDestroy();
    });

    it('reads a machine once for a burst of changes', async () => {
      const { fake } = await setup();
      const before = fake.callCount('getMachine', 'a');

      fake.startMachine('a', db.uuid);
      await wait(100);
      fake.pauseMachine('a', db.uuid);
      await wait(100);
      fake.resumeMachine('a', db.uuid);
      await wait(objectDebounceMs);

      expect(fake.callCount('getMachine', 'a') - before).toBe(1);
    });

    it('reads different machines separately', async () => {
      const { fake } = await setup();
      const before = fake.callCount('getMachine', 'a');

      fake.startMachine('a', db.uuid);
      fake.pauseMachine('a', web.uuid);
      await wait(objectDebounceMs);

      expect(fake.callCount('getMachine', 'a') - before).toBe(2);
    });

    it('adds a defined machine and removes an undefined one at once', async () => {
      const { fake, model, events } = await setup();
      events.length = 0;

      const uuid = fake.defineMachine('a', { name: 'new-one' });
      await wait(objectDebounceMs);
      expect(names(model.listMachines(admin).machines)).toContain('new-one');

      fake.undefineMachine('a', uuid);
      await settle();

      expect(names(model.listMachines(admin).machines)).not.toContain(
        'new-one',
      );
      expect(events.at(-1)).toEqual({
        kind: 'machine-removed',
        hostId: 'a',
        uuid,
      });
    });

    it('keeps each machine’s disks and interfaces for administrators, without streaming them', async () => {
      const { fake, model, events } = await setup();
      events.length = 0;

      const hardware = model.listMachineHardware(admin, 'a');
      expect(hardware.host.available).toBe(true);
      expect(names(hardware.machines)).toEqual(
        names(
          model.listMachines(admin).machines.filter((m) => m.hostId === 'a'),
        ),
      );
      const stored = await fake.inventoryPort.getMachine({
        hostId: 'a',
        uuid: web.uuid,
      });
      expect(hardware.machines.find(({ uuid }) => uuid === web.uuid)).toEqual({
        uuid: web.uuid,
        name: stored.name,
        disks: stored.disks,
        interfaces: stored.interfaces,
      });
      expect(() => model.listMachineHardware(alice, 'a')).toThrow(
        ForbiddenException,
      );

      const uuid = fake.defineMachine('a', { name: 'new-one' });
      await wait(objectDebounceMs);
      expect(names(model.listMachineHardware(admin, 'a').machines)).toContain(
        'new-one',
      );
      for (const event of events) {
        if (event.kind === 'machine')
          expect(event.machine).not.toHaveProperty('disks');
      }

      fake.undefineMachine('a', uuid);
      await settle();
      expect(
        names(model.listMachineHardware(admin, 'a').machines),
      ).not.toContain('new-one');
    });

    it('removes a machine that is gone by the time it is read again', async () => {
      const { fake, model } = await setup();

      fake.pauseMachine('a', web.uuid);
      fake.removeMachineQuietly('a', web.uuid);
      await wait(objectDebounceMs);

      expect(names(model.listMachines(admin).machines)).not.toContain('a-web');
    });

    it('patches the networks and pools a host reports changed', async () => {
      const { fake, model } = await setup();

      fake.stopNetwork('a', seedA.networks[0].uuid);
      fake.stopPool('a', images.uuid);
      await wait(objectDebounceMs);

      expect(
        model
          .listNetworks(admin, 'a')
          .networks.find(({ uuid }) => uuid === seedA.networks[0].uuid)?.state,
      ).toBe('inactive');
      expect(
        model
          .listStoragePools(admin, 'a')
          .pools.find(({ uuid }) => uuid === images.uuid)?.state,
      ).toBe('inactive');
      expect(fake.callCount('listNetworks', 'a')).toBe(2);
    });

    it('applies a change that arrived while the host was being read in full', async () => {
      const { fake, model } = await setup({ connected: false });
      const release = fake.hold('listStoragePools', 'a');

      fake.connect('a');
      await settle();
      // The machines were read; now the machine changes before the build ends.
      fake.changeMachineQuietly('a', db.uuid, (machine) => {
        machine.state = 'running';
      });
      fake.emit({
        hostId: 'a',
        kind: 'machine',
        uuid: db.uuid,
        change: 'started',
      });
      release();
      await settle();
      // The build holds what it read; the change is applied after the debounce.
      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('shutoff');
      await wait(objectDebounceMs);

      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('running');
      expect(model.listMachines(admin).hosts[0].available).toBe(true);
    });

    it('rebuilds a host when a refresh fails for a reason other than "gone"', async () => {
      const { fake, model } = await setup();
      fake.failNext('getMachine', new LibvirtAdapterError('Timeout'), {
        hostId: 'a',
      });

      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs);
      expect(model.listMachines(admin).hosts[0].stale).toBe(true);

      await wait(1_000);

      expect(model.listMachines(admin).hosts[0].stale).toBe(false);
      expect(
        model.listMachines(admin).machines.find(({ uuid }) => uuid === db.uuid)
          ?.state,
      ).toBe('running');
    });

    it('stops reading after it is destroyed', async () => {
      const { fake, model } = await setup();

      fake.startMachine('a', db.uuid);
      model.onModuleDestroy();
      await wait(objectDebounceMs * 2);

      expect(fake.callCount('getMachine')).toBe(0);
    });
  });

  describe('volumes', () => {
    it('reads a pool’s volumes on first request, then serves them until a pool event', async () => {
      const { fake, model } = await setup();

      const first = await model.listVolumes(admin, 'a', images.uuid);
      const second = await model.listVolumes(admin, 'a', images.uuid);

      expect(first.volumes.map(({ name }) => name).sort()).toEqual([
        'a-web.qcow2',
        'blank.img',
      ]);
      expect(second.volumes).toEqual(first.volumes);
      expect(fake.callCount('listVolumes')).toBe(1);

      fake.addVolume('a', images.uuid, 'extra.qcow2', 1024);
      await wait(objectDebounceMs);

      const third = await model.listVolumes(admin, 'a', images.uuid);
      expect(third.volumes.map(({ name }) => name)).toContain('extra.qcow2');
      expect(fake.callCount('listVolumes')).toBe(2);
    });

    it('serves cached volumes, marked stale, while the host is down', async () => {
      const { fake, model } = await setup();
      await model.listVolumes(admin, 'a', images.uuid);

      fake.drop('a');
      const result = await model.listVolumes(admin, 'a', images.uuid);

      expect(result.host.stale).toBe(true);
      expect(result.volumes).toHaveLength(2);
    });

    it('reports libvirt’s errors for a first read', async () => {
      const { fake, model } = await setup();
      const stopped = seedA.pools[1];

      await expect(
        model.listVolumes(admin, 'a', stopped.uuid),
      ).rejects.toMatchObject({ kind: 'InvalidState' });
      fake.drop('a');
      await expect(
        model.listVolumes(admin, 'a', stopped.uuid),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
      await expect(
        model.listVolumes(admin, 'nope', stopped.uuid),
      ).rejects.toMatchObject({ kind: 'NotFound' });
    });

    it('forgets the volumes of a pool that stopped', async () => {
      const { fake, model } = await setup();
      await model.listVolumes(admin, 'a', images.uuid);

      fake.stopPool('a', images.uuid);
      await wait(objectDebounceMs);

      await expect(
        model.listVolumes(admin, 'a', images.uuid),
      ).rejects.toMatchObject({ kind: 'InvalidState' });
    });
  });

  describe('scope', () => {
    const owners = {
      [`a/${web.uuid}`]: 'alice',
      [`b/${ci.uuid}`]: 'bob',
    };

    it('shows `all` every machine and an owner only theirs', async () => {
      const { model } = await setup({ owners });

      expect(model.listMachines(admin).machines).toHaveLength(5);
      expect(names(model.listMachines(alice).machines)).toEqual(['a-web']);
      expect(names(model.listMachines(bob).machines)).toEqual(['b-ci']);
      expect(
        model.listMachines({ userId: 'carol', scope: 'owner' }).machines,
      ).toEqual([]);
    });

    it('shows nobody but `all` an unowned machine (every machine, until ownership exists)', async () => {
      const { model } = await setup();

      expect(model.listMachines(alice).machines).toEqual([]);
      expect(model.listMachines(admin).machines).toHaveLength(5);
    });

    it('answers not found for a machine outside the scope without asking the host', async () => {
      const { fake, model } = await setup({ owners });

      await expect(
        model.getMachine(bob, { hostId: 'a', uuid: web.uuid }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        model.getMachineXml(bob, { hostId: 'a', uuid: web.uuid }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        model.getMachine(alice, { hostId: 'a', uuid: db.uuid }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      expect(fake.callCount('getMachine')).toBe(0);
      expect(fake.callCount('getMachineXml')).toBe(0);

      const own = await model.getMachine(alice, {
        hostId: 'a',
        uuid: web.uuid,
      });
      expect(own.machine.disks).toHaveLength(2);
      const xml = await model.getMachineXml(alice, {
        hostId: 'a',
        uuid: web.uuid,
      });
      expect(xml.xml).toContain(web.uuid);
      expect(xml.xml).not.toContain('a-web-console-secret');
    });

    it('keeps host-level reads for `all`', async () => {
      const { model } = await setup({ owners });

      expect(() => model.listNetworks(alice, 'a')).toThrow(ForbiddenException);
      expect(() => model.listStoragePools(alice, 'a')).toThrow(
        ForbiddenException,
      );
      await expect(
        model.listVolumes(alice, 'a', images.uuid),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(model.listNetworks(admin, 'a').networks).toHaveLength(2);
    });
  });

  describe('not found', () => {
    it('is what an unknown host, machine or malformed id answer', async () => {
      const { model } = await setup();

      await expect(
        model.getMachine(admin, { hostId: 'nope', uuid: web.uuid }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        model.getMachine(admin, { hostId: 'a', uuid: ci.uuid }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        model.getMachine(admin, { hostId: 'a', uuid: 'not-a-uuid' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      expect(() => model.listNetworks(admin, 'nope')).toThrow(
        LibvirtAdapterError,
      );
      expect(() => model.listStoragePools(admin, 'nope')).toThrow(
        LibvirtAdapterError,
      );
    });

    it('is not hidden by a host that is down: reads of the machine say so', async () => {
      const { fake, model } = await setup();

      fake.drop('a');

      await expect(
        model.getMachine(admin, { hostId: 'a', uuid: web.uuid }),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
    });
  });
});
