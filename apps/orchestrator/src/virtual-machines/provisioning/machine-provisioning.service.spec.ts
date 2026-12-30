import { BadRequestException } from '@nestjs/common';
import {
  type ImportPlan,
  type ImportRequest,
  LibvirtAdapterError,
  type LibvirtMachineProvisioningPort,
  type MachineBlueprint,
  type MachineRef,
  type MachineStorageDisk,
  type RemovalDisk,
} from '@rebroid/libvirt-adapter/contracts';
import {
  InMemoryLibvirt,
  seedHosts,
  type SeedHost,
} from '@rebroid/libvirt-adapter/testing';
import {
  noMachineActionJournal,
  userContext,
} from '../lifecycle/machine-actions';
import { newRecord } from '../metadata/machine-metadata.rules';
import { NetworkConfigService } from '../networks/network-config.service';
import {
  FakeNetworkConfig,
  fakeNetworkConfigXml,
} from '../testing/fake-network-config';
import {
  lifecycleMachines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineProvisioningService } from './machine-provisioning.service';
import { MachineTemplatesService } from './machine-templates.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const context = userContext({ userId: 'admin', scope: 'all' });
const alice = userContext({ userId: 'alice', scope: 'owner' });
const mac = '52:54:00:aa:bb:01';

const input = (overrides: Record<string, unknown> = {}) => ({
  hostId: 'a',
  name: 'lab',
  displayName: null,
  ownerUserId: 'alice',
  xml: null,
  start: false,
  recipe: {
    osPreset: 'ubuntu',
    vcpus: 2,
    memoryMib: 4096,
    firmware: 'uefi',
    tpm: false,
    cpuMode: 'host-passthrough',
    diskBus: 'virtio',
    nicModel: 'virtio',
    video: 'virtio',
    sound: false,
    guestAgent: true,
    clock: 'utc',
    hyperv: false,
    disk: {
      kind: 'new',
      poolUuid: '11111111-1111-1111-1111-111111111111',
      sizeBytes: 20 * 1024 ** 3,
      format: 'qcow2',
    },
    cdrom: null,
    network: {
      kind: 'network',
      name: 'a-nat',
      mac,
      fixedIp: '192.168.151.50',
    },
    autostart: false,
    ...overrides,
  },
});

describe('MachineProvisioningService create with a fixed address', () => {
  let fake: InMemoryLibvirt;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let network: FakeNetworkConfig;
  let created: string[];
  let define: LibvirtMachineProvisioningPort['create'];
  let service: MachineProvisioningService;
  let templateName: string;

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    network = new FakeNetworkConfig();
    created = [];
    templateName = 'Lab';
    define = (hostId, { name, uuid }) => {
      created.push(name);
      fake.defineMachine(hostId, { name, uuid });
      return Promise.resolve({ uuid });
    };
    service = new MachineProvisioningService(
      world.changes,
      {
        create: (...args: Parameters<typeof define>) => define(...args),
      } as unknown as LibvirtMachineProvisioningPort,
      fake.lifecyclePort,
      { listDisks: () => Promise.resolve([]) },
      world.model,
      world.store,
      world.claims,
      world.lifecycle,
      {
        usable: () => ({
          id: 'template',
          name: templateName,
          hostId: 'a',
          maxPerUser: 1,
          recipe: JSON.stringify(input({ network: null }).recipe),
        }),
        countOwned: (...args: [string, string]) =>
          MachineTemplatesService.prototype.countOwned.apply(
            { store: world.store } as never,
            args,
          ),
      } as never,
      new NetworkConfigService(
        network,
        fakeNetworkConfigXml,
        world.model,
        world.changes,
      ),
      noMachineActionJournal,
    );
  });

  afterEach(() => world.close());

  it('reserves the address and records the owner', async () => {
    const { machine } = await service.createFromRecipe(context, input());

    expect(machine.name).toBe('lab');
    expect(network.reserved()).toEqual([mac]);
    expect(world.store.ownerOf(machine)).toBe('alice');
  });

  it('records the chosen color, and refuses one that is not offered', async () => {
    const colorOf = async (color: unknown) => {
      const { machine } = await service.createFromTemplate(alice, {
        templateId: 'template',
        displayName: null,
        color,
        start: false,
      });
      return world.store.get(machine)?.color;
    };
    await expect(colorOf('navy')).rejects.toBeInstanceOf(BadRequestException);
    expect(await colorOf('teal')).toBe('teal');

    const { machine } = await service.createFromRecipe(context, {
      ...input(),
      color: 'pink',
    });
    expect(world.store.get(machine)?.color).toBe('pink');
  });

  it('cuts a long template name to a display name without splitting an emoji', async () => {
    templateName = `${'a'.repeat(63)}\u{1f680} rest`;

    const { machine } = await service.createFromTemplate(alice, {
      templateId: 'template',
      displayName: null,
      start: false,
    });

    expect(world.store.get(machine)?.displayName).toBe('a'.repeat(63));
  });

  it('reserves nothing when a restore refuses the create', async () => {
    await world.admission.close();

    await expect(
      service.createFromRecipe(context, input()),
    ).rejects.toMatchObject({ response: { code: 'restore_in_progress' } });

    expect(created).toEqual([]);
    expect(network.reserved()).toEqual([]);
  });

  it('gives the address back when the create fails', async () => {
    define = () => Promise.reject(new LibvirtAdapterError('Failed'));

    await expect(
      service.createFromRecipe(context, input()),
    ).rejects.toMatchObject({ kind: 'Failed' });

    expect(network.reserved()).toEqual([]);
  });

  it('gives the address back when a restore started while the create was failing', async () => {
    let restore: Promise<void> | undefined;
    define = () => {
      restore = world.admission.close();
      return Promise.reject(new LibvirtAdapterError('Failed'));
    };

    await expect(
      service.createFromRecipe(context, input()),
    ).rejects.toMatchObject({ kind: 'Failed' });

    await restore;
    expect(network.reserved()).toEqual([]);
  });

  it('finishes an admitted create when a restore starts before the address is stored', async () => {
    let restore: Promise<void> | undefined;
    network.beforeDefine = () => {
      restore ??= world.admission.close();
      return Promise.resolve();
    };

    await service.createFromRecipe(context, input());

    await restore;
    expect(created).toEqual(['lab']);
    expect(network.reserved()).toEqual([mac]);
  });

  it('reports a failed autostart and keeps the machine and its address', async () => {
    fake.failNext('setAutostart', new LibvirtAdapterError('Failed'));

    const result = await service.createFromRecipe(
      context,
      input({ autostart: true }),
    );

    expect(result).toMatchObject({
      machine: { name: 'lab', autostart: false },
      incomplete: ['autostart'],
    });
    expect(network.reserved()).toEqual([mac]);
  });

  it('creates nothing when the record could not be stored', async () => {
    jest
      .spyOn(world.store, 'update')
      .mockRejectedValueOnce(new Error('disk full'));

    await expect(service.createFromRecipe(context, input())).rejects.toThrow(
      'disk full',
    );

    expect(created).toEqual([]);
    expect(network.reserved()).toEqual([]);
  });

  describe('with an uncertain outcome', () => {
    const minutes = (count: number) => count * 60_000;
    let uuid: string;

    beforeEach(() => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      });
      service.onModuleInit();
      define = (_hostId, blueprint) => {
        uuid = blueprint.uuid;
        return Promise.reject(new LibvirtAdapterError('ConnectionLost'));
      };
    });

    afterEach(() => {
      service.onModuleDestroy();
      jest.useRealTimers();
    });

    const loseReply = async (overrides = {}) => {
      await expect(
        service.createFromRecipe(context, input(overrides)),
      ).rejects.toMatchObject({ kind: 'ConnectionLost' });
    };
    const ref = () => ({ hostId: 'a', uuid });
    const pass = async (ms: number) => {
      await jest.advanceTimersByTimeAsync(ms);
      await world.flush();
    };

    it('keeps the record and the address until the create can no longer run, then gives them back', async () => {
      await loseReply();

      await pass(minutes(2));
      expect(world.store.ownerOf(ref())).toBe('alice');
      expect(network.reserved()).toEqual([mac]);

      await pass(minutes(1));
      expect(world.store.get(ref())).toBeUndefined();
      expect(network.reserved()).toEqual([]);
    });

    it('keeps both when the machine did appear', async () => {
      await loseReply();
      fake.defineMachine('a', { name: 'lab', uuid });

      await pass(minutes(4));

      expect(world.store.ownerOf(ref())).toBe('alice');
      expect(network.reserved()).toEqual([mac]);
    });

    it('waits for the host when it is away at that time', async () => {
      await loseReply();
      fake.drop('a');
      await pass(minutes(10));
      expect(world.store.ownerOf(ref())).toBe('alice');

      fake.connect('a');
      await pass(1_000);

      expect(world.store.get(ref())).toBeUndefined();
      expect(network.reserved()).toEqual([]);
    });

    it('lets the owner create from a template again once the lost machine is settled', async () => {
      const fromTemplate = () =>
        service.createFromTemplate(alice, {
          templateId: 'template',
          displayName: null,
          start: false,
        });
      await expect(fromTemplate()).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
      define = (hostId, blueprint) => {
        fake.defineMachine(hostId, blueprint);
        return Promise.resolve({ uuid: blueprint.uuid });
      };
      await expect(fromTemplate()).rejects.toMatchObject({
        response: { code: 'template_limit_reached' },
      });

      await pass(minutes(3));

      await expect(fromTemplate()).resolves.toMatchObject({ incomplete: [] });
    });

    it('waits longer for a create that copies a disk', async () => {
      await loseReply({
        disk: {
          kind: 'clone',
          poolUuid: '11111111-1111-1111-1111-111111111111',
          from: {
            poolUuid: '11111111-1111-1111-1111-111111111111',
            volume: 'base.qcow2',
          },
          mode: 'copy',
          sizeBytes: null,
        },
      });

      await pass(minutes(120));
      expect(world.store.ownerOf(ref())).toBe('alice');
      await pass(minutes(1));
      expect(world.store.get(ref())).toBeUndefined();
    });
  });
});

describe('MachineProvisioningService on machines that exist', () => {
  let fake: InMemoryLibvirt;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let removed: { ref: MachineRef; forceOff: boolean }[];
  let service: MachineProvisioningService;
  let disks: RemovalDisk[];
  let used: MachineStorageDisk[];
  let templates: MachineTemplatesService;

  const poolUuid = 'aaaaaaaa-1111-1111-1111-111111111111';
  const templateRecipe = {
    cdrom: { poolUuid: poolUuid.toUpperCase(), volume: 'installer.iso' },
    disk: { kind: 'clone', from: { poolUuid, volume: 'golden.qcow2' } },
  };
  const diskOf = (name: string): RemovalDisk => ({
    target: 'vda',
    device: 'disk',
    volume: {
      poolUuid,
      poolName: 'images',
      name,
      capacityBytes: 1,
      path: `/images/${name}`,
    },
    source: `/images/${name}`,
  });

  const open = async (seeds: { id: string; seed: SeedHost }[]) => {
    fake = new InMemoryLibvirt(seeds);
    world = await openLifecycleWorld(fake);
    removed = [];
    disks = [];
    used = [];
    templates = new MachineTemplatesService(
      {
        list: () =>
          Promise.resolve([
            { id: 't', hostId: 'a', recipe: JSON.stringify(templateRecipe) },
          ]),
      } as never,
      world.store,
    );
    await templates.onModuleInit();
    service = new MachineProvisioningService(
      world.changes,
      {
        removalDisks: () => Promise.resolve(disks),
        create: (hostId: string, { name, uuid }: MachineBlueprint) => {
          fake.defineMachine(hostId, { name, uuid });
          return Promise.resolve({ uuid });
        },
        remove: (ref: MachineRef, options: { forceOff: boolean }) => {
          removed.push({ ref, forceOff: options.forceOff });
          return Promise.resolve({ deleted: [], failed: [] });
        },
      } as unknown as LibvirtMachineProvisioningPort,
      fake.lifecyclePort,
      { listDisks: () => Promise.resolve(used) },
      world.model,
      world.store,
      world.claims,
      world.lifecycle,
      templates,
      {} as never,
      noMachineActionJournal,
    );
  };

  afterEach(() => world.close());

  const both = [
    { id: 'a', seed: seedA },
    { id: 'b', seed: seedB },
  ];

  it.each(['installer.iso', 'golden.qcow2'])(
    'keeps %s, which a template uses, from being deleted by an owner',
    async (volume) => {
      await open(both);
      disks = [diskOf(volume), diskOf('own.qcow2')];

      const plan = await service.removalPlan(
        alice.caller,
        lifecycleMachines.web,
      );
      expect(plan.map(({ deletable }) => deletable)).toEqual([false, true]);
      await expect(
        service.remove(alice, lifecycleMachines.web, {
          volumes: [{ poolUuid, volume }],
          forceOff: false,
        }),
      ).rejects.toMatchObject({ response: { code: 'volume_not_deletable' } });
      expect(removed).toEqual([]);

      // An administrator may, but is not led to it.
      const [shared] = await service.removalPlan(
        context.caller,
        lifecycleMachines.web,
      );
      expect(shared).toMatchObject({ deletable: true, suggested: false });
    },
  );

  it('deletes a machine by force while another change of it hangs', async () => {
    await open(both);
    const release = fake.hold('reboot');
    const hanging = world.lifecycle
      .perform(context, lifecycleMachines.web, 'reboot')
      .catch((error: unknown) => error);
    await world.flush();

    const removal = service.remove(context, lifecycleMachines.web, {
      volumes: [],
      forceOff: true,
    });
    await world.flush();
    expect(fake.callCount('forceOff')).toBe(1);
    expect(removed).toEqual([]);

    // Turning the machine off is what ends the hanging change.
    release();
    await removal;
    await hanging;
    expect(removed).toEqual([{ ref: lifecycleMachines.web, forceOff: true }]);
  });

  it('deletes a machine that is off with forceOff, and leaves a running one on without it', async () => {
    await open(both);

    await service.remove(context, lifecycleMachines.db, {
      volumes: [],
      forceOff: true,
    });
    await service.remove(context, lifecycleMachines.web, {
      volumes: [],
      forceOff: false,
    });

    expect(removed.map(({ ref }) => ref)).toEqual([
      lifecycleMachines.db,
      lifecycleMachines.web,
    ]);
    // Once, refused, for the machine that is off.
    expect(fake.callCount('forceOff')).toBe(1);
  });

  it('leaves turning off to the deletion of a transient machine, which is gone once it is off', async () => {
    await open(both);
    const scratch = {
      hostId: 'a',
      uuid: 'a0000000-0000-4000-8000-000000000003',
    };

    await service.remove(context, scratch, { volumes: [], forceOff: true });

    expect(fake.callCount('forceOff')).toBe(0);
    expect(removed).toEqual([{ ref: scratch, forceOff: true }]);
  });

  it('refuses a deletion by force while a restore runs', async () => {
    await open(both);
    await world.admission.close();

    await expect(
      service.remove(context, lifecycleMachines.web, {
        volumes: [],
        forceOff: true,
      }),
    ).rejects.toMatchObject({ response: { code: 'restore_in_progress' } });

    expect(fake.callCount('forceOff')).toBe(0);
    expect(removed).toEqual([]);
  });

  it('does not turn a machine off when a volume may not be deleted with it', async () => {
    await open(both);

    await expect(
      service.remove(context, lifecycleMachines.web, {
        volumes: [{ poolUuid: seedA.pools[0].uuid, volume: 'other.qcow2' }],
        forceOff: true,
      }),
    ).rejects.toMatchObject({ response: { code: 'volume_not_deletable' } });

    expect(fake.callCount('forceOff')).toBe(0);
    expect(removed).toEqual([]);
  });

  it('names a machine that shares the disk only to who may see it', async () => {
    const [web, db, scratch] = seedA.machines;
    const shared = { ...web.disks[0], file: '/images/shared.qcow2' };
    await open([
      {
        id: 'a',
        seed: {
          ...seedA,
          machines: [
            { ...web, disks: [shared] },
            db,
            { ...scratch, disks: [shared] },
          ],
        },
      },
      both[1],
    ]);
    disks = [diskOf('shared.qcow2')];

    const planOf = async ({ caller }: typeof alice) =>
      (await service.removalPlan(caller, lifecycleMachines.web))[0];
    expect(await planOf(alice)).toMatchObject({
      sharedWith: [],
      deletable: false,
    });
    expect(await planOf(context)).toMatchObject({
      sharedWith: [scratch.name],
      deletable: false,
    });
  });

  describe('a disk that a machine uses', () => {
    const pool = seedA.pools[0];
    const [web, db, scratch] = seedA.machines;
    const source = { kind: 'file', path: `${pool.path}/a-web.qcow2` } as const;
    const from = { poolUuid: pool.uuid, volume: 'a-web.qcow2' };
    const copy = {
      kind: 'clone',
      poolUuid: pool.uuid,
      from,
      mode: 'copy',
      sizeBytes: null,
    };
    const openWith = (state: 'running' | 'shutoff') =>
      open([
        {
          id: 'a',
          seed: {
            ...seedA,
            machines: [
              web,
              db,
              {
                ...scratch,
                state,
                disks: [{ ...web.disks[0], file: source.path }],
              },
            ],
          },
        },
        both[1],
      ]);
    const create = (disk: object) =>
      service.createFromRecipe(context, input({ disk, network: null }));

    // The pool says qcow2.
    it.each([
      ['copied', copy],
      ['reused', { kind: 'existing', ...from }],
    ])(
      'is not %s in another format than the machine reads it in',
      async (_name, disk) => {
        await openWith('shutoff');
        used = [{ source, format: 'raw' } as MachineStorageDisk];
        await expect(create(disk)).rejects.toMatchObject({
          reason: 'disk_image_unsafe',
        });

        used = [{ source, format: 'qcow2' } as MachineStorageDisk];
        await expect(create(disk)).resolves.toMatchObject({ incomplete: [] });
      },
    );

    it('is refused without the name of a machine the caller cannot see', async () => {
      await openWith('running');
      jest.spyOn(templates, 'usable').mockReturnValue({
        id: 't',
        name: 'Lab',
        hostId: 'a',
        maxPerUser: null,
        recipe: JSON.stringify(input({ disk: copy, network: null }).recipe),
      } as never);
      const refusal = async (create: Promise<unknown>) =>
        (
          (await create.catch((error: unknown) => error)) as {
            response: { code: string; message: string };
          }
        ).response;

      const forOwner = await refusal(
        service.createFromTemplate(alice, {
          templateId: 't',
          displayName: null,
          start: false,
        }),
      );
      expect(forOwner.code).toBe('clone_source_in_use');
      expect(forOwner.message).not.toContain(scratch.name);
      expect((await refusal(create(copy))).message).toContain(scratch.name);
    });
  });

  it('refuses to copy the disk of a running machine, whatever another host says of the same UUID', async () => {
    const pool = seedA.pools[0];
    const [source] = seedA.machines;
    await open([
      {
        id: 'a',
        seed: {
          ...seedA,
          machines: [
            {
              ...source,
              disks: [{ ...source.disks[0], file: `${pool.path}/a-web.qcow2` }],
            },
          ],
        },
      },
      {
        id: 'b',
        seed: {
          ...seedB,
          machines: [{ ...source, name: 'b-web', state: 'shutoff' }],
        },
      },
    ]);

    await expect(
      service.createFromRecipe(
        context,
        input({
          disk: {
            kind: 'clone',
            poolUuid: pool.uuid,
            from: { poolUuid: pool.uuid, volume: 'a-web.qcow2' },
            mode: 'copy',
            sizeBytes: null,
          },
        }),
      ),
    ).rejects.toMatchObject({ response: { code: 'clone_source_in_use' } });
  });
});

describe('MachineProvisioningService import', () => {
  const newUuid = '7c1f0e5a-2b34-4c6d-8e9f-0a1b2c3d4e5f';
  const [seededWeb] = seedA.machines;
  const fileOf = ({ name = 'lab', uuid = newUuid, address = mac } = {}) =>
    `<domain type='kvm'><name>${name}</name><uuid>${uuid}</uuid><devices><interface type='network'><mac address='${address}'/></interface></devices></domain>`;

  let fake: InMemoryLibvirt;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let requests: ImportRequest[];
  let importMachine: LibvirtMachineProvisioningPort['importMachine'];
  let service: MachineProvisioningService;

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    requests = [];
    importMachine = (hostId, { name, uuid }) => {
      fake.defineMachine(hostId, { name, uuid });
      return Promise.resolve({ uuid });
    };
    const planImport = (
      _hostId: string,
      request: ImportRequest,
    ): Promise<ImportPlan> => {
      requests.push(request);
      return Promise.resolve({
        xml: request.xml,
        arch: 'x86_64',
        machineType: 'q35',
        osId: null,
        vcpus: 2,
        memoryBytes: 1024 ** 3,
        firmware: { type: 'bios', secureBoot: false },
        tpm: false,
        disks: [
          {
            target: 'vda',
            device: 'disk',
            source: seededWeb.disks[0].file ?? null,
            presence: 'found',
            volume: null,
          },
        ],
        interfaces: [],
        reach: [],
        changes: request.replaceMacs.map((from) => ({
          code: 'mac' as const,
          from,
          to: null,
        })),
        warnings: [],
      });
    };
    service = new MachineProvisioningService(
      world.changes,
      {
        planImport,
        importMachine: (...args: Parameters<typeof importMachine>) => {
          requests.push(args[1]);
          return importMachine(...args);
        },
      } as unknown as LibvirtMachineProvisioningPort,
      fake.lifecyclePort,
      { listDisks: () => Promise.resolve([]) },
      world.model,
      world.store,
      world.claims,
      world.lifecycle,
      {} as never,
      {} as never,
      noMachineActionJournal,
    );
  });

  afterEach(() => world.close());

  const plan = (xml: string) => service.planImport(context.caller, 'a', xml);
  const importFile = (xml: string, overrides = {}) =>
    service.importMachine(context, {
      hostId: 'a',
      xml,
      name: 'lab',
      displayName: null,
      ownerUserId: 'alice',
      start: false,
      ...overrides,
    });

  it('keeps the UUID and the MAC address, and records the owner', async () => {
    const { machine } = await importFile(fileOf());
    expect(machine).toMatchObject({ name: 'lab', uuid: newUuid });
    expect(world.store.ownerOf(machine)).toBe('alice');
    expect(requests).toMatchObject([{ uuid: newUuid, replaceMacs: [] }]);
  });

  it('starts the machine when asked', async () => {
    const { machine } = await importFile(fileOf(), { start: true });
    expect(machine.state).toBe('running');
  });

  it.each([lifecycleMachines.db, lifecycleMachines.archive])(
    'replaces a UUID that a machine of any host has: $hostId',
    async ({ uuid }) => {
      const { machine } = await importFile(fileOf({ uuid }));
      expect(machine.uuid).not.toBe(uuid);
      expect(world.store.ownerOf({ hostId: 'a', uuid: machine.uuid })).toBe(
        'alice',
      );
    },
  );

  it('names the machines that have the address, the disk and the name', async () => {
    const address = seededWeb.interfaces[0].mac;
    const result = await plan(
      fileOf({ name: 'a-web', address: address.toUpperCase() }),
    );
    expect(result).toMatchObject({
      name: 'a-web',
      displayName: null,
      nameTaken: true,
      disks: [{ usedBy: ['a-web'] }],
      changes: [{ code: 'mac', from: address, holder: 'a-web' }],
    });
    expect(result).not.toHaveProperty('xml');
  });

  it('makes a valid name and keeps the one in the file for display', async () => {
    await expect(
      plan(fileOf({ name: 'Windows 10 Gaming' })),
    ).resolves.toMatchObject({
      name: 'windows-10-gaming',
      displayName: 'Windows 10 Gaming',
      nameTaken: false,
    });
  });

  it('gives back the record that the UUID had when the import fails', async () => {
    const ref = { hostId: 'a', uuid: newUuid };
    await world.store.update([ref], () => ({
      ...newRecord('a', newUuid, new Date(0)),
      ownerUserId: 'bob',
      note: 'was here before',
    }));
    importMachine = () => {
      expect(world.store.ownerOf(ref)).toBe('alice');
      return Promise.reject(
        new LibvirtAdapterError('Unsupported', undefined, 'import_refused'),
      );
    };
    await expect(importFile(fileOf())).rejects.toMatchObject({
      reason: 'import_refused',
    });
    expect(world.store.get(ref)).toMatchObject({
      ownerUserId: 'bob',
      note: 'was here before',
    });
  });

  it('is only for administrators', async () => {
    await expect(
      service.planImport(alice.caller, 'a', fileOf()),
    ).rejects.toBeDefined();
    await expect(
      service.importMachine(alice, {
        hostId: 'a',
        xml: fileOf(),
        name: 'lab',
        displayName: null,
        ownerUserId: 'alice',
        start: false,
      }),
    ).rejects.toBeDefined();
    expect(requests).toEqual([]);
  });
});
