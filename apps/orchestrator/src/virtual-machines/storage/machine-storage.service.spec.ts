import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type {
  LibvirtMachineStoragePort,
  MachineJobStats,
} from '../../libvirt/contracts/libvirt-machine-storage';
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
    listDisks: jest.fn(async () => []),
    resizeDisk: jest.fn(async () => undefined),
    startBlockJob: jest.fn(async () => null),
    blockJobInfo: jest.fn(async () => null),
    abortBlockJob: jest.fn(async () => undefined),
    setBlockJobSpeed: jest.fn(async () => undefined),
    setBlockThreshold: jest.fn(async () => undefined),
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
