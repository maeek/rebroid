import type {
  LibvirtMachineSnapshotsPort,
  DefinitionDifference,
} from '@rebroid/libvirt-adapter/contracts';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineClaims } from '../lifecycle/machine-claims.service';
import type { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { userContext } from '../lifecycle/machine-actions';
import { MachineSnapshotsService } from './machine-snapshots.service';

const ref = { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' };
const owner = { userId: 'alice', scope: 'owner' as const };
const admin = { userId: 'admin', scope: 'all' as const };

const snapshot = {
  name: 'base',
  description: null,
  createdAtMs: 1,
  state: 'shutoff',
  parent: null,
  current: true,
  memory: 'none' as const,
  disks: [],
};

const world = (state = 'running') => {
  const port = {
    list: jest.fn(async () => [snapshot]),
    create: jest.fn(async () => ({ ...snapshot, name: 'next' })),
    definitionChanges: jest.fn(async (): Promise<DefinitionDifference[]> => []),
    revert: jest.fn(async () => undefined),
    delete: jest.fn(async () => undefined),
  } satisfies LibvirtMachineSnapshotsPort;
  const actions: string[] = [];
  const fresh = { host: { state: 'connected' }, machine: { ...ref, state } };
  const lifecycle = {
    runExclusive: jest.fn(
      async (
        _context: unknown,
        machine: typeof ref,
        what: { action: string },
        work: (machine: typeof ref) => Promise<unknown>,
      ) => {
        actions.push(what.action);
        return work(machine);
      },
    ),
    openingMachine: jest.fn(
      async (_context: unknown, _ref: unknown, call: () => Promise<void>) => {
        actions.push('claim');
        await call();
      },
    ),
    readAfterChange: async () => fresh,
  } as unknown as VirtualMachineLifecycleService;
  const model = {
    isVisible: () => true,
    readFresh: jest.fn(async () => fresh),
  } as unknown as InventoryReadModel;
  const claims = {
    observe: jest.fn(async () => undefined),
  } as unknown as MachineClaims;
  return {
    port,
    actions,
    claims,
    service: new MachineSnapshotsService(port, lifecycle, model, claims),
  };
};

describe('MachineSnapshotsService', () => {
  it('lists snapshots for anyone who sees the machine', async () => {
    const { service } = world();
    await expect(service.list(owner, ref)).resolves.toEqual([snapshot]);
  });

  it('lets an owner change the snapshots of a machine they see', async () => {
    const { service, port } = world();
    await service.create(userContext(owner), ref, { name: 'next' });
    await service.revert(userContext(owner), ref, 'base');
    await service.delete(userContext(owner), ref, 'base');
    expect(port.create).toHaveBeenCalled();
    expect(port.revert).toHaveBeenCalled();
    expect(port.delete).toHaveBeenCalled();
  });

  const changed = (fields: string[], beyondFields = false) =>
    ({
      scope: 'device',
      id: 'disk:vda',
      kind: 'disk',
      change: 'changed',
      fields,
      beyondFields,
    }) as const;

  it.each<[string, DefinitionDifference[]]>([
    ['a limit set since', [{ scope: 'setting', name: 'memtune' }]],
    ['another image format', [changed(['bus', 'format'])]],
    ['a setting no field shows', [changed(['bus'], true)]],
    [
      'a device taken away since',
      [{ ...changed([]), change: 'added', id: 'disk:vdb' }],
    ],
  ])(
    'refuses an owner a revert that undoes %s, and not an administrator',
    async (_what, changes) => {
      const { service, port } = world();
      port.definitionChanges.mockResolvedValue(changes);

      await expect(
        service.revert(userContext(owner), ref, 'base'),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: 'snapshot_reserved_hardware' },
      });
      expect(port.revert).not.toHaveBeenCalled();

      await service.revert(userContext(admin), ref, 'base');
      expect(port.revert).toHaveBeenCalled();
    },
  );

  it('lets an owner revert what they may change themselves', async () => {
    const { service, port } = world();
    port.definitionChanges.mockResolvedValue([
      { scope: 'setting', name: 'vcpus' },
      { scope: 'setting', name: 'memoryMiB' },
      changed(['bus']),
      { ...changed([]), change: 'removed', id: 'disk:vdb' },
    ]);
    await service.revert(userContext(owner), ref, 'base');
    expect(port.revert).toHaveBeenCalled();
  });

  it('does not revert for an owner when the snapshot cannot be compared', async () => {
    const { service, port } = world();
    port.definitionChanges.mockRejectedValue(new Error('unsupported'));
    await expect(
      service.revert(userContext(owner), ref, 'base'),
    ).rejects.toThrow('unsupported');
    expect(port.revert).not.toHaveBeenCalled();
  });

  it('hides the snapshots of a machine the caller does not see', async () => {
    const { port, service } = world();
    (
      service as unknown as { model: { isVisible: () => boolean } }
    ).model.isVisible = () => false;
    await expect(
      service.create(userContext(owner), ref, { name: 'next' }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await expect(
      service.revert(userContext(owner), ref, 'base'),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await expect(
      service.delete(userContext(owner), ref, 'base'),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(port.create).not.toHaveBeenCalled();
    expect(port.revert).not.toHaveBeenCalled();
    expect(port.delete).not.toHaveBeenCalled();
  });

  it('refuses a name the machine already uses', async () => {
    const { service, port } = world();
    await expect(
      service.create(userContext(admin), ref, { name: 'base' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(port.create).not.toHaveBeenCalled();
  });

  it('claims a stopped machine that a snapshot with memory brings back running', async () => {
    const { service, port, actions } = world('shutoff');
    port.list.mockResolvedValue([
      { ...snapshot, name: 'live', memory: 'internal', state: 'running' },
    ] as never);
    await service.revert(userContext(admin), ref, 'live');
    expect(actions).toEqual(['snapshot-revert', 'claim']);
    expect(port.revert).toHaveBeenCalled();
  });

  it('refuses to revert to a snapshot the machine does not have', async () => {
    const { service, port } = world();
    await expect(
      service.revert(userContext(admin), ref, 'missing'),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(port.revert).not.toHaveBeenCalled();
  });

  it('runs each change as a machine change and lets the claim follow a revert', async () => {
    const { service, actions, claims } = world();
    await service.create(userContext(admin), ref, { name: 'next' });
    const result = await service.revert(userContext(admin), ref, 'base');
    await service.delete(userContext(admin), ref, 'base');
    expect(actions).toEqual([
      'snapshot-create',
      'snapshot-revert',
      'snapshot-delete',
    ]);
    expect(result.machine).toMatchObject({ state: 'running' });
    expect(claims.observe).toHaveBeenCalledWith(result.machine);
  });
});
