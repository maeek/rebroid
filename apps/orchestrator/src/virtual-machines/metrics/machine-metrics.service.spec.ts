import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type {
  LibvirtInventoryPort,
  MachineStats,
} from '@rebroid/libvirt-adapter/contracts';
import type { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { openMetricDatabase } from '../../host-metrics/testing';
import type { LibvirtHostsPort } from '../../libvirt/contracts/libvirt-hosts.port';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { MachineMetricsService } from './machine-metrics.service';

const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111';
const caller = { scope: 'all' } as Caller;
const stats: MachineStats = {
  sampledAtMs: 1,
  cpuTimeNs: 1,
  vcpus: null,
  memory: {
    currentBytes: null,
    maximumBytes: null,
    availableBytes: null,
    usedBytes: 5 * 1024 ** 2,
    residentBytes: null,
  },
  disks: [],
  interfaces: [],
};

describe('MachineMetricsService', () => {
  let db: SerializedSqliteDataSource;
  let service: MachineMetricsService;
  let state: string;
  const listMachineStats = vi.fn();
  const machineMetrics = vi.fn();
  const assertVisible = vi.fn();

  beforeEach(async () => {
    vi.resetAllMocks();
    state = 'connected';
    listMachineStats.mockResolvedValue([{ uuid, stats }]);
    db = await openMetricDatabase();
    service = new MachineMetricsService(
      db,
      {
        current: () => ({
          keepHistory: true,
          sampleSeconds: 30,
          retentionDays: 7,
        }),
      },
      {
        list: () => [
          { id: 'far', kind: 'ssh', state: { state: 'connected' } },
          { id: 'own', kind: 'local', state: { state } },
        ],
      } as unknown as LibvirtHostsPort,
      { listMachineStats } as unknown as LibvirtInventoryPort,
      {
        assertVisible,
        withVcpus: (_ref: unknown, sample: MachineStats) => sample,
      } as unknown as InventoryReadModel,
      {
        containerUsage: vi.fn(),
        containerMetrics: vi.fn(),
        machineMetrics,
      },
    );
  });
  afterEach(() => db.destroy());

  it('measures its own host with one call, and no host over SSH', async () => {
    await service.sample();
    expect(listMachineStats.mock.calls).toEqual([['own']]);
    const { history } = await service.metrics(
      caller,
      { hostId: 'own', uuid },
      '1h',
    );
    expect(history.memoryBytes).toEqual([5 * 1024 ** 2]);
    expect(machineMetrics).not.toHaveBeenCalled();

    // The same UUID on another host is another machine.
    await service.metrics(caller, { hostId: 'far', uuid }, '1h');
    expect(machineMetrics).toHaveBeenCalledWith('far', uuid, '1h');
  });

  it('leaves libvirt alone while it is away', async () => {
    state = 'connecting';
    await service.sample();
    expect(listMachineStats).not.toHaveBeenCalled();
  });

  it('answers nobody who may not see the machine', async () => {
    assertVisible.mockImplementation(() => {
      throw new Error('NotFound');
    });
    await expect(
      service.metrics(caller, { hostId: 'far', uuid }, '1h'),
    ).rejects.toThrow('NotFound');
    expect(machineMetrics).not.toHaveBeenCalled();
  });
});
