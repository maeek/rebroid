import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { Caller } from '../scope/caller';
import {
  InventoryReadModel,
  objectDebounceMs,
} from './inventory-read-model.service';
import type { InventoryReadEvent } from './inventory-read-types';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const images = seedA.pools[0];

const admin: Caller = { userId: 'admin', scope: 'all' };
const alice: Caller = { userId: 'alice', scope: 'owner' };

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
    inMemoryHostsPort(fake),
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

const settle = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const names = (machines: { name: string }[]) =>
  machines.map(({ name }) => name).sort();

describe('InventoryReadModel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T10:00:00.000Z'));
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

    it('retries a build that failed, with backoff, and stays unavailable meanwhile', async () => {
      const { fake, model } = await setup({ connected: false });
      fake.failNext('readHostSnapshot', new LibvirtAdapterError('Timeout'), {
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
    it('keeps a fresh read when an older read of the same machine finishes later', async () => {
      const fake = new InMemoryLibvirt([
        { id: 'a', seed: seedA, connected: true },
      ]);
      const port = fake.inventoryPort;
      const releases: (() => void)[] = [];
      let hold = false;
      const model = new InventoryReadModel(
        inMemoryHostsPort(fake),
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
});
