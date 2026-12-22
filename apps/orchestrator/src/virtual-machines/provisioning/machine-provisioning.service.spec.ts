import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { LibvirtMachineProvisioningPort } from '../../libvirt/contracts/libvirt-machine-provisioning';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import {
  noMachineActionJournal,
  userContext,
} from '../lifecycle/machine-actions';
import { NetworkConfigService } from '../networks/network-config.service';
import {
  FakeNetworkConfig,
  fakeNetworkConfigXml,
} from '../testing/fake-network-config';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { MachineProvisioningService } from './machine-provisioning.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const context = userContext({ userId: 'admin', scope: 'all' });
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

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    network = new FakeNetworkConfig();
    created = [];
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
      world.model,
      world.store,
      world.claims,
      world.lifecycle,
      {} as never,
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

  it('keeps the address of a machine whose record could not be stored', async () => {
    jest
      .spyOn(world.store, 'update')
      .mockRejectedValueOnce(new Error('disk full'));

    await expect(service.createFromRecipe(context, input())).rejects.toThrow(
      'disk full',
    );

    expect(created).toEqual(['lab']);
    expect(network.reserved()).toEqual([mac]);
  });
});
