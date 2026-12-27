import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { InventoryReadEvent } from '../inventory/inventory-read-types';
import type { StoredConnection } from '../persistence/machine-metadata.entity';
import type { Caller } from '../scope/caller';
import { openMetadataDatabase } from '../testing/metadata-database';
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits';
import { MachineMetadataService } from './machine-metadata.service';
import { MachineMetadataStore } from './machine-metadata.store';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = { hostId: 'a', uuid: seedA.machines[0].uuid };
const db = { hostId: 'a', uuid: seedA.machines[1].uuid };
const ci = { hostId: 'b', uuid: seedB.machines[0].uuid };

const admin: Caller = { userId: 'admin', scope: 'all' };
const alice: Caller = { userId: 'alice', scope: 'owner' };
const bob: Caller = { userId: 'bob', scope: 'owner' };

const day = 86_400_000;

const flush = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await jest.advanceTimersByTimeAsync(0);
    await new Promise((resolve) => setImmediate(resolve));
  }
};
const later = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
  await flush();
};

const setup = async ({ graceDays = 30 }: { graceDays?: number } = {}) => {
  const database = await openMetadataDatabase();
  const fake = new InMemoryLibvirt([
    { id: 'a', seed: seedA },
    { id: 'b', seed: seedB },
  ]);
  const start = async () => {
    const store = new MachineMetadataStore(database.repository);
    await store.onModuleInit();
    const model = new InventoryReadModel(
      inMemoryHostsPort(fake),
      fake.inventoryPort,
      fake.eventsPort,
      store,
    );
    const service = new MachineMetadataService(store, model, {
      get: () => graceDays,
    } as unknown as ConfigService);
    model.onModuleInit();
    service.onModuleInit();
    await flush();
    return { store, model, service };
  };
  const parts = await start();
  const events: InventoryReadEvent[] = [];
  parts.model.subscribe((event) => events.push(event));
  return { ...parts, fake, database, events, restart: start };
};

describe('MachineMetadataService', () => {
  let open: Awaited<ReturnType<typeof setup>>;

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    jest.setSystemTime(new Date('2026-12-17T10:00:00.000Z'));
  });

  afterEach(async () => {
    await open.database.db.destroy();
    jest.useRealTimers();
  });

  describe('merging into reads and scoping by owner', () => {
    it('gives a machine without a row no owner, tags or note', async () => {
      open = await setup();

      expect(open.model.annotationOf(web)).toEqual({
        ownerUserId: null,
        tags: [],
        note: '',
        displayName: null,
        icon: null,
        color: null,
      });
      expect(open.model.listMachines(alice).machines).toEqual([]);
      expect(open.model.listMachines(admin).machines).toHaveLength(5);
    });

    it('shows an owner their machines with the tags and note', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      await open.service.updateMetadata(alice, web, {
        tags: ['prod', ' web '],
        note: ' the front end ',
      });

      expect(open.model.annotationOf(web)).toEqual({
        ownerUserId: 'alice',
        tags: ['prod', 'web'],
        note: 'the front end',
        displayName: null,
        icon: null,
        color: null,
      });
      expect(
        open.model.listMachines(alice).machines.map(({ uuid }) => uuid),
      ).toEqual([web.uuid]);
      expect(open.model.listMachines(bob).machines).toEqual([]);
      await expect(open.model.getMachine(bob, web)).rejects.toMatchObject({
        kind: 'NotFound',
      });
    });

    it('moves a machine to its new owner and announces the change', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      open.events.length = 0;

      await open.service.assignOwner(admin, web, 'bob');

      expect(open.model.isVisible(alice, web)).toBe(false);
      expect(open.model.isVisible(bob, web)).toBe(true);
      expect(open.events).toEqual([
        expect.objectContaining({
          kind: 'machine',
          machine: expect.objectContaining({ uuid: web.uuid }),
        }),
      ]);
    });

    it('keeps rows across a restart of the service', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      await open.service.updateMetadata(admin, web, {
        tags: ['kept'],
        note: 'n',
      });

      const again = await open.restart();

      expect(again.model.annotationOf(web)).toEqual({
        ownerUserId: 'alice',
        tags: ['kept'],
        note: 'n',
        displayName: null,
        icon: null,
        color: null,
      });
    });

    it('keeps a machine’s record through a rename and through a redefine with the same UUID', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      await open.service.updateMetadata(alice, web, {
        tags: ['prod'],
        note: 'keep me',
      });

      open.fake.renameMachine('a', web.uuid, 'renamed');
      await later(1_000);
      expect(open.model.annotationOf(web).tags).toEqual(['prod']);

      open.fake.undefineMachine('a', web.uuid);
      await later(1_000);
      open.fake.defineMachine('a', { name: 'redefined', uuid: web.uuid });
      await later(1_000);

      expect(open.model.annotationOf(web)).toEqual({
        ownerUserId: 'alice',
        tags: ['prod'],
        note: 'keep me',
        displayName: null,
        icon: null,
        color: null,
      });
      expect(open.model.listMachines(alice).machines).toEqual([
        expect.objectContaining({ uuid: web.uuid, name: 'redefined' }),
      ]);
    });
  });

  describe('writes', () => {
    it('lets the owner and `all` set tags and a note, and nobody else', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');

      await expect(
        open.service.updateMetadata(bob, web, { tags: ['x'], note: '' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        open.service.updateMetadata(alice, db, { tags: ['x'], note: '' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await open.service.updateMetadata(alice, web, { tags: ['a'], note: '' });
      await open.service.updateMetadata(admin, db, { tags: ['b'], note: '' });

      expect(open.model.annotationOf(web).tags).toEqual(['a']);
      expect(open.model.annotationOf(db).tags).toEqual(['b']);
    });

    it('lets only `all` assign, transfer or remove an owner', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');

      await expect(
        open.service.assignOwner(alice, web, 'bob'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await open.service.assignOwner(admin, web, null);

      expect(open.model.ownerOf(web)).toBeNull();
    });

    it('needs the machine in the snapshot of a connected host', async () => {
      open = await setup();

      await expect(
        open.service.assignOwner(admin, { hostId: 'a', uuid: 'nope' }, 'x'),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        open.service.assignOwner(admin, { hostId: 'zz', uuid: web.uuid }, 'x'),
      ).rejects.toMatchObject({ kind: 'NotFound' });

      open.fake.drop('a');
      await later(0);

      const failure = open.service.updateMetadata(admin, web, {
        tags: [],
        note: 'n',
      });
      await expect(failure).rejects.toBeInstanceOf(LibvirtAdapterError);
      await expect(failure).rejects.toMatchObject({ kind: 'HostUnavailable' });
      await expect(
        open.service.assignOwner(admin, web, 'alice'),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
      expect(open.store.all()).toEqual([]);
    });

    it('bounds tags and the note, and trims and de-duplicates tags', async () => {
      open = await setup();
      const { maxTags, maxTagLength, maxNoteLength } = machineMetadataLimits;
      const tooMany = Array.from({ length: maxTags + 1 }, (_, i) => `t${i}`);

      for (const input of [
        { tags: tooMany, note: '' },
        { tags: ['x'.repeat(maxTagLength + 1)], note: '' },
        { tags: [' '], note: '' },
        { tags: ['bad\ttag'], note: '' },
        { tags: [1], note: '' },
        { tags: [], note: 'n'.repeat(maxNoteLength + 1) },
      ]) {
        await expect(
          open.service.updateMetadata(admin, web, input),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(open.store.all()).toEqual([]);

      await open.service.updateMetadata(admin, web, {
        tags: ['a', ' a ', 'b'],
        note: 'n'.repeat(maxNoteLength),
      });
      expect(open.model.annotationOf(web).tags).toEqual(['a', 'b']);
    });

    it('keeps no row for a machine with no owner, tags or note', async () => {
      open = await setup();
      await open.service.updateMetadata(admin, web, { tags: ['a'], note: '' });
      expect(open.store.all()).toHaveLength(1);

      await open.service.updateMetadata(admin, web, { tags: [], note: '' });

      expect(open.store.all()).toEqual([]);
    });
  });

  describe('display name and icon', () => {
    it('sets them, leaves omitted fields alone and clears them with null', async () => {
      open = await setup();
      await open.service.updateMetadata(admin, web, {
        tags: ['t'],
        note: 'n',
      });

      await open.service.updateMetadata(admin, web, {
        displayName: '  Web  ',
        icon: 'fedora',
        color: 'cyan',
      });
      expect(open.model.annotationOf(web)).toMatchObject({
        tags: ['t'],
        note: 'n',
        displayName: 'Web',
        icon: 'fedora',
        color: 'cyan',
      });

      await open.service.updateMetadata(admin, web, { icon: null });
      expect(open.model.annotationOf(web)).toMatchObject({
        displayName: 'Web',
        icon: null,
        color: 'cyan',
      });
    });

    it('refuses a bad name or icon and keeps the record as it was', async () => {
      open = await setup();
      await open.service.updateMetadata(admin, web, { displayName: 'Web' });

      for (const input of [
        { displayName: '' },
        { displayName: 'x'.repeat(65) },
        { displayName: 'a\u0000b' },
        { icon: 'beos' },
        { color: 'navy' },
      ]) {
        await expect(
          open.service.updateMetadata(admin, web, input),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(open.model.annotationOf(web).displayName).toBe('Web');
    });

    it('announces the change to streams and keeps no row once everything is cleared', async () => {
      open = await setup();
      await open.service.updateMetadata(admin, web, { displayName: 'Web' });
      expect(open.events).toEqual([
        expect.objectContaining({ kind: 'machine' }),
      ]);

      await open.service.updateMetadata(admin, web, {
        displayName: null,
        color: 'red',
      });
      expect(open.store.get(web)).toMatchObject({ color: 'red' });

      await open.service.updateMetadata(admin, web, { color: null });
      expect(open.store.get(web)).toBeUndefined();
    });

    it('survives a restart, a libvirt rename and the grace period of an undefined machine', async () => {
      open = await setup({ graceDays: 30 });
      await open.service.updateMetadata(admin, web, {
        displayName: 'Web',
        icon: 'arch',
      });

      open.fake.renameMachine('a', web.uuid, 'renamed');
      await later(1_000);
      expect(open.model.annotationOf(web)).toMatchObject({
        displayName: 'Web',
        icon: 'arch',
      });

      open.fake.undefineMachine('a', web.uuid);
      await later(29 * day);
      await open.service.sweep();
      open.fake.defineMachine('a', { name: 'again', uuid: web.uuid });
      await later(1_000);

      const again = await open.restart();
      expect(again.model.annotationOf(web)).toMatchObject({
        displayName: 'Web',
        icon: 'arch',
      });
    });
  });

  describe('linked remote desktops', () => {
    const ssh: StoredConnection = {
      id: 'one',
      name: 'Shell',
      protocol: 'ssh',
      host: 'shell.example',
      port: 22,
      identity: null,
      createdAt: '2026-12-17T10:00:00.000Z',
    };
    const vnc: StoredConnection = {
      ...ssh,
      id: 'two',
      name: 'Screen',
      protocol: 'vnc',
      host: null,
      port: 5900,
    };
    const add =
      (...added: StoredConnection[]) =>
      (stored: readonly StoredConnection[]) => [...stored, ...added];

    it('keep a record that holds nothing else, also over a restart, until the last one goes', async () => {
      open = await setup();
      const { service, store, database, restart } = open;

      await service.changeConnections(admin, db, add());
      expect(store.get(db)).toBeUndefined();
      await service.changeConnections(admin, web, add(ssh, vnc));
      await service.updateMetadata(admin, web, { tags: ['x'] });
      await service.updateMetadata(admin, web, { tags: [] });

      const again = await restart();
      expect(again.service.connectionsOf(web)).toEqual([ssh, vnc]);
      again.model.onModuleDestroy();

      await service.changeConnections(admin, web, () => []);
      expect(store.get(web)).toBeUndefined();
      expect(await database.repository.list()).toEqual([]);
    });

    it('lose nothing when two are added at once, and stay as they are when a change throws', async () => {
      open = await setup();
      const { service } = open;

      await Promise.all([
        service.changeConnections(admin, web, add(ssh)),
        service.changeConnections(admin, web, add(vnc)),
      ]);
      await expect(
        service.changeConnections(admin, web, () => {
          throw new Error('refused');
        }),
      ).rejects.toThrow('refused');

      expect(service.connectionsOf(web)).toEqual([ssh, vnc]);
    });

    it('can be changed by the owner of a machine that its connected host has', async () => {
      open = await setup();
      const { service, fake } = open;
      await service.assignOwner(admin, web, 'alice');

      await service.changeConnections(alice, web, add(ssh));
      await expect(
        service.changeConnections(bob, web, () => []),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      fake.drop('a');
      await flush();
      await expect(
        service.changeConnections(alice, web, () => []),
      ).rejects.toThrow(LibvirtAdapterError);

      expect(service.connectionsOf(web)).toEqual([ssh]);
    });

    it('go with the machine after the grace period, not before', async () => {
      open = await setup();
      await open.service.changeConnections(admin, web, add(ssh));
      open.fake.undefineMachine('a', web.uuid);
      await later(29 * day);
      expect((await open.service.sweep()).connectionIds).toEqual([]);
      expect(open.service.connectionsOf(web)).toEqual([ssh]);

      await later(2 * day);
      expect((await open.service.sweep()).connectionIds).toEqual([ssh.id]);
      expect(open.service.connectionsOf(web)).toEqual([]);
    });

    it('remember the first identity only, also when two sessions bring one at once', async () => {
      open = await setup();
      const { service } = open;
      await service.changeConnections(admin, web, add(ssh, vnc));

      expect(
        await Promise.all([
          service.pinConnectionIdentity(web, ssh, 'first'),
          service.pinConnectionIdentity(web, ssh, 'second'),
          service.pinConnectionIdentity(web, ssh, 'first'),
        ]),
      ).toEqual([true, false, true]);
      expect(service.connectionsOf(web)).toEqual([
        { ...ssh, identity: 'first' },
        vnc,
      ]);

      expect(await service.trustConnectionIdentity(web, ssh, 'second')).toBe(
        true,
      );
      expect(service.connectionsOf(web)[0].identity).toBe('second');
    });

    it.each([
      ['another protocol', { protocol: 'vnc' }],
      ['another address', { host: 'other.example' }],
      ['no typed address', { host: null }],
      ['another port', { port: 2222 }],
      ['another id', { id: 'three' }],
    ] as const)(
      'take no identity for %s than they have now',
      async (_label, change) => {
        open = await setup();
        const { service } = open;
        await service.changeConnections(admin, web, add(ssh));
        const target = { ...ssh, ...change };

        expect(await service.pinConnectionIdentity(web, target, 'x')).toBe(
          false,
        );
        expect(await service.trustConnectionIdentity(web, target, 'x')).toBe(
          false,
        );
        expect(service.connectionsOf(web)).toEqual([ssh]);
      },
    );
  });

  describe('Remote Desktop', () => {
    const fingerprint = 'ab'.repeat(32);
    const other = 'cd'.repeat(32);

    it('lets only `all` set the address, which survives a restart and clears with null', async () => {
      open = await setup();
      const { service, store, database, restart } = open;
      await expect(
        service.setRdpAddress(alice, web, '192.0.2.10'),
      ).rejects.toThrow(ForbiddenException);

      expect(await service.setRdpAddress(admin, web, '192.0.2.10')).toBe(
        '192.0.2.10',
      );
      const again = await restart();
      expect(again.service.rdpOf(web)).toEqual({
        certificate: null,
        address: '192.0.2.10',
      });
      again.model.onModuleDestroy();

      expect(await service.setRdpAddress(admin, web, null)).toBeNull();
      expect(store.get(web)).toBeUndefined();
      expect(await database.repository.list()).toEqual([]);
    });

    it.each([
      'guest.example',
      '192.0.2.10:3390',
      '127.0.0.1',
      '::1',
      '0.0.0.0',
      '169.254.1.1',
      '224.0.0.1',
    ])('refuses %s as the address of a guest', async (address) => {
      open = await setup();

      await expect(
        open.service.setRdpAddress(admin, web, address),
      ).rejects.toThrow(BadRequestException);
      expect(open.store.get(web)).toBeUndefined();
    });

    it('needs the machine in the snapshot of a connected host to set the address', async () => {
      open = await setup();
      open.fake.drop('a');
      await flush();

      await expect(
        open.service.setRdpAddress(admin, web, '192.0.2.10'),
      ).rejects.toThrow(LibvirtAdapterError);
    });

    it('remembers the first certificate only, also when two sessions bring one at once', async () => {
      open = await setup();
      const { service } = open;

      expect(
        await Promise.all([
          service.pinRdpCertificate(web, fingerprint),
          service.pinRdpCertificate(web, other),
          service.pinRdpCertificate(web, fingerprint),
        ]),
      ).toEqual([true, false, true]);
      expect(service.rdpOf(web).certificate).toBe(fingerprint);
      expect(service.rdpOf(db).certificate).toBeNull();
    });

    it('trusts another certificate when told to, and keeps it when the address changes', async () => {
      open = await setup();
      const { service } = open;
      await service.pinRdpCertificate(web, fingerprint);

      await service.trustRdpCertificate(web, other);
      await service.setRdpAddress(admin, web, '192.0.2.10');
      await service.setRdpAddress(admin, web, null);

      expect(service.rdpOf(web)).toEqual({ certificate: other, address: null });
    });

    it('keeps the certificate when owner, tags and note are cleared', async () => {
      open = await setup();
      const { service } = open;
      await service.updateMetadata(admin, web, { tags: ['x'] });
      await service.pinRdpCertificate(web, fingerprint);

      await service.updateMetadata(admin, web, { tags: [] });

      expect(service.rdpOf(web).certificate).toBe(fingerprint);
    });
  });

  describe('deleted users', () => {
    it('removes the owner, keeps tags and notes, and drops the machine from the user’s view', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      await open.service.updateMetadata(admin, web, {
        tags: ['prod'],
        note: 'n',
      });
      await open.service.assignOwner(admin, db, 'alice');
      await open.service.assignOwner(admin, ci, 'bob');
      open.events.length = 0;

      const cleared = await open.service.clearOwners(['alice', 'ghost']);

      expect(cleared).toBe(2);
      expect(open.model.annotationOf(web)).toEqual({
        ownerUserId: null,
        tags: ['prod'],
        note: 'n',
        displayName: null,
        icon: null,
        color: null,
      });
      expect(open.model.annotationOf(db).ownerUserId).toBeNull();
      expect(open.model.annotationOf(ci).ownerUserId).toBe('bob');
      expect(open.model.listMachines(alice).machines).toEqual([]);
      expect(open.events).toHaveLength(2);
      // The row that said only "alice" is gone; the tagged one stays.
      expect(
        open.store
          .all()
          .map(({ uuid }) => uuid)
          .sort(),
      ).toEqual([web.uuid, ci.uuid].sort());
    });
  });

  describe('last seen and the orphan clock', () => {
    it('records the last time a live snapshot showed the machine', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      await later(2 * day);
      expect(
        Date.now() - (open.store.get(web)?.lastSeenAt.getTime() ?? 0),
      ).toBeGreaterThanOrEqual(2 * day);

      open.fake.restart('a');
      await later(5_000);

      expect(
        Date.now() - (open.store.get(web)?.lastSeenAt.getTime() ?? 0),
      ).toBeLessThan(10_000);
    });

    it('deletes a row after the machine has been missing for the grace period, not before', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      open.fake.undefineMachine('a', web.uuid);
      await later(1_000);

      await later(29 * day);
      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(web)?.unseenMs).toBeGreaterThan(28 * day);

      await later(2 * day);
      expect(await open.service.sweep()).toMatchObject({
        deleted: [expect.any(Object)],
      });
      expect(open.store.get(web)).toBeUndefined();
      expect(await open.database.repository.list()).toEqual([]);
    });

    it('takes the grace period from the config', async () => {
      open = await setup({ graceDays: 2 });
      await open.service.assignOwner(admin, web, 'alice');
      open.fake.undefineMachine('a', web.uuid);
      await later(1_000);

      await later(1 * day);
      expect((await open.service.sweep()).deleted).toEqual([]);
      await later(2 * day);
      expect((await open.service.sweep()).deleted).toHaveLength(1);
    });

    it('does not advance while the host is unreachable', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      open.fake.undefineMachine('a', web.uuid);
      await later(1_000);
      await later(10 * day);
      await open.service.sweep();
      const before = open.store.get(web)?.unseenMs ?? 0;
      expect(before).toBeGreaterThan(9 * day);

      open.fake.drop('a');
      await later(1_000);
      await later(60 * day);
      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(web)?.unseenMs).toBeLessThan(before + 5_000);

      open.fake.restore('a');
      await later(1_000);
      await later(19 * day);
      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      await later(2 * day);
      expect(await open.service.sweep()).toMatchObject({
        deleted: [expect.any(Object)],
      });
    });

    it('keeps a removed host’s records for the grace period and then deletes them', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      open.fake.deleteHost('b');
      await later(1_000);

      await later(29 * day);
      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(ci)).toMatchObject({ ownerUserId: 'bob' });

      await later(2 * day);
      expect(await open.service.sweep()).toMatchObject({
        deleted: [expect.any(Object)],
      });
      expect(open.store.get(ci)).toBeUndefined();
    });

    it('keeps the records of a host that is added again within the grace period', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      open.fake.deleteHost('b');
      await later(1_000);
      await later(20 * day);
      await open.service.sweep();

      open.fake.addHost({ id: 'b', seed: seedB });
      await later(1_000);
      await later(20 * day);

      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(ci)).toMatchObject({ ownerUserId: 'bob' });
    });

    it('hides the machines of a removed host from their owners and shows them to administrators', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      expect(open.model.isVisible(bob, ci)).toBe(true);

      open.fake.deleteHost('b');
      await later(1_000);

      expect(open.model.isVisible(bob, ci)).toBe(false);
      expect(open.model.isVisible(admin, ci)).toBe(true);
      expect(open.store.get(ci)).toMatchObject({ ownerUserId: 'bob' });
      expect(open.store.get(ci)?.hostRemovedAt).toBeInstanceOf(Date);
    });

    it('gives the machines back to their owners when the host is added again', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      open.fake.deleteHost('b');
      await later(1_000);
      expect(open.model.isVisible(bob, ci)).toBe(false);

      open.fake.addHost({ id: 'b', seed: seedB });
      open.fake.connect('b');
      await later(1_000);

      expect(open.model.isVisible(bob, ci)).toBe(true);
      expect(open.store.get(ci)?.hostRemovedAt).toBeNull();
    });

    it('keeps a removed host’s machines administrator-only across a restart', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      open.fake.deleteHost('b');
      await later(1_000);

      const restarted = await open.restart();

      expect(restarted.model.isVisible(bob, ci)).toBe(false);
      expect(restarted.model.isVisible(admin, ci)).toBe(true);
    });

    it('does not delete the records of a disabled or unreachable host that still exists', async () => {
      open = await setup();
      await open.service.assignOwner(admin, ci, 'bob');
      open.fake.drop('b');
      await later(1_000);

      await later(90 * day);

      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(ci)).toMatchObject({ ownerUserId: 'bob' });
    });

    it('starts over when the machine comes back', async () => {
      open = await setup();
      await open.service.assignOwner(admin, web, 'alice');
      open.fake.undefineMachine('a', web.uuid);
      await later(1_000);
      await later(20 * day);
      await open.service.sweep();
      expect(open.store.get(web)?.unseenMs).toBeGreaterThan(19 * day);

      open.fake.defineMachine('a', { name: 'back', uuid: web.uuid });
      await later(1_000);

      expect(open.store.get(web)?.unseenMs).toBe(0);
    });

    it('never deletes a machine that is in the snapshot', async () => {
      open = await setup({ graceDays: 1 });
      await open.service.assignOwner(admin, web, 'alice');

      await later(10 * day);

      expect(await open.service.sweep()).toMatchObject({ deleted: [] });
      expect(open.store.get(web)?.unseenMs).toBe(0);
    });
  });
});
