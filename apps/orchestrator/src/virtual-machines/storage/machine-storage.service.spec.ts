import {
  LibvirtAdapterError,
  type LibvirtMachineStoragePort,
  type MachineJobStats,
  type MachineStorageDisk,
} from '@rebroid/libvirt-adapter/contracts';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { userContext } from '../lifecycle/machine-actions';
import type { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineStorageService } from './machine-storage.service';

const ref = { hostId: 'a', uuid: 'A0000000-0000-4000-8000-000000000001' };
const owner = { userId: 'alice', scope: 'owner' as const };
const admin = { userId: 'admin', scope: 'all' as const };
const idle: MachineJobStats = {
  type: 'none',
  operation: 'unknown',
  timeElapsedMs: null,
  timeRemainingMs: null,
  dataTotalBytes: null,
  dataProcessedBytes: null,
  dataRemainingBytes: null,
  memoryTotalBytes: null,
  memoryProcessedBytes: null,
  memoryRemainingBytes: null,
  diskTotalBytes: null,
  diskProcessedBytes: null,
  diskRemainingBytes: null,
};

const world = () => {
  const port = {
    listDisks: jest.fn(async (): Promise<MachineStorageDisk[]> => []),
    resizeDisk: jest.fn(async () => undefined),
    startBlockJob: jest.fn(async () => null),
    abortBlockJob: jest.fn(async () => undefined),
    setBlockJobSpeed: jest.fn(async () => undefined),
    jobStats: jest.fn(async () => idle),
    abortJob: jest.fn(async () => undefined),
    listCheckpoints: jest.fn(async () => []),
    createCheckpoint: jest.fn(async () => ({
      name: 'c1',
      description: null,
      createdAtMs: 1,
      parent: null,
      disks: [],
    })),
    deleteCheckpoint: jest.fn(async () => undefined),
    beginBackup: jest.fn(async () => undefined),
    backup: jest.fn(async () => null),
    freezeFilesystems: jest.fn(async () => 2),
    thawFilesystems: jest.fn(async () => 2),
  } satisfies LibvirtMachineStoragePort;
  const actions: string[] = [];
  const lifecycle = {
    runExclusive: jest.fn(
      async (
        _context: unknown,
        machine: typeof ref,
        what: { action: string },
        work: (machine: typeof ref) => Promise<unknown>,
      ) => {
        actions.push(what.action);
        return work({ ...machine, uuid: machine.uuid.toLowerCase() });
      },
    ),
  } as unknown as VirtualMachineLifecycleService;
  const model = { isVisible: () => true } as unknown as InventoryReadModel;
  return {
    port,
    actions,
    service: new MachineStorageService(port, lifecycle, model),
  };
};

describe('MachineStorageService', () => {
  it('shows and changes storage for administrators only', async () => {
    const { service, port } = world();
    await expect(service.read(owner, ref)).rejects.toMatchObject({
      kind: 'NotFound',
    });
    await expect(
      service.resizeDisk(userContext(owner), ref, 'vda', 1),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(port.resizeDisk).not.toHaveBeenCalled();
  });

  it('reads the parts a stopped machine lacks as null', async () => {
    const { service, port } = world();
    port.listCheckpoints.mockRejectedValueOnce(
      new LibvirtAdapterError('Unsupported'),
    );
    port.jobStats.mockRejectedValueOnce(
      new LibvirtAdapterError('InvalidState'),
    );
    await expect(service.read(admin, ref)).resolves.toEqual({
      disks: [],
      checkpoints: null,
      job: null,
      backup: null,
    });
    expect(port.listDisks).toHaveBeenCalledWith(
      { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' },
      undefined,
    );
  });

  it('shows only a running domain job', async () => {
    const { service, port } = world();
    port.jobStats.mockResolvedValueOnce({
      ...idle,
      type: 'unbounded',
      operation: 'backup',
    });
    const view = await service.read(admin, ref);
    expect(view.job).toMatchObject({ operation: 'backup' });
  });

  it('fails the read when the host is gone', async () => {
    const { service, port } = world();
    port.listCheckpoints.mockRejectedValueOnce(
      new LibvirtAdapterError('ConnectionLost'),
    );
    await expect(service.read(admin, ref)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
  });

  describe('a job on a chain the caller read', () => {
    const image = (index: number, name: string) => ({
      index,
      source: { kind: 'file' as const, path: `/images/${name}.qcow2` },
      format: 'qcow2',
    });
    const disk: MachineStorageDisk = {
      target: 'vda',
      device: 'disk',
      bus: 'virtio',
      source: { kind: 'file', path: '/images/top.qcow2' },
      format: 'qcow2',
      readonly: false,
      capacityBytes: 1,
      allocationBytes: 1,
      physicalBytes: 1,
      backingChain: [image(2, 'mid'), image(1, 'base')],
      job: null,
    };
    const commit = { kind: 'commit', active: true, base: 1 } as const;
    const started = async (now: MachineStorageDisk) => {
      const { service, port } = world();
      port.listDisks.mockResolvedValueOnce([disk]);
      const [{ chainRevision }] = (await service.read(admin, ref)).disks;
      port.listDisks.mockResolvedValueOnce([now]);
      const result = service.startBlockJob(
        userContext(admin),
        ref,
        'vda',
        commit,
        chainRevision,
      );
      return { result, port };
    };

    it('starts while the disk has the same images', async () => {
      const { result, port } = await started({
        ...disk,
        allocationBytes: 2,
        physicalBytes: 2,
      });
      await expect(result).resolves.toBeNull();
      expect(port.startBlockJob).toHaveBeenCalledWith(
        expect.anything(),
        'vda',
        commit,
        undefined,
      );
    });

    it.each([
      [
        'a snapshot added an image',
        {
          source: { kind: 'file' as const, path: '/images/new.qcow2' },
          backingChain: [image(3, 'top'), ...disk.backingChain],
        },
      ],
      [
        'a start gave the images other numbers',
        { backingChain: [image(1, 'mid'), image(2, 'base')] },
      ],
    ])('is refused once %s', async (_label, change) => {
      const { result, port } = await started({ ...disk, ...change });
      await expect(result).rejects.toMatchObject({
        status: 409,
        response: { code: 'disk_chain_changed' },
      });
      expect(port.startBlockJob).not.toHaveBeenCalled();
    });
  });

  it('records each change under its own action', async () => {
    const { service, actions, port } = world();
    const context = userContext(admin);
    await service.resizeDisk(context, ref, 'vda', 10);
    await service.startBlockJob(context, ref, 'vda', { kind: 'pull' });
    await service.endBlockJob(context, ref, 'vda', true);
    await service.createCheckpoint(context, ref, { name: 'c1' });
    await service.deleteCheckpoint(context, ref, 'c1', 'children');
    await service.beginBackup(context, ref, {
      disks: [{ target: 'vda', include: true }],
      destinationDir: '/backups',
      format: 'qcow2',
    });
    await service.abortJob(context, ref);
    await expect(service.freezeFilesystems(context, ref)).resolves.toBe(2);
    await service.thawFilesystems(context, ref, ['/']);
    expect(actions).toEqual([
      'disk-resize',
      'block-job',
      'block-job',
      'checkpoint-create',
      'checkpoint-delete',
      'backup',
      'job-abort',
      'fs-freeze',
      'fs-thaw',
    ]);
    expect(port.deleteCheckpoint).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      { children: 'children' },
      undefined,
    );
  });
});
