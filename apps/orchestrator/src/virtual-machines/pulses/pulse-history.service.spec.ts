import type { LibvirtInventoryPort } from '../../libvirt/contracts/libvirt-inventory.port';
import type { MachineStats } from '../../libvirt/contracts/libvirt-machine-stats';
import type { ConsoleSessionService } from '../console/sessions/console-session.service';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { PULSE_LINGER_MS, PulseHistoryService } from './pulse-history.service';

const admin = { userId: 'admin', scope: 'all' } as Caller;
const owner = { userId: 'bob', scope: 'owner' } as Caller;
const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';

const statsAt = (at: number, cpuSeconds: number): MachineStats => ({
  sampledAtMs: at,
  cpuTimeNs: cpuSeconds * 1e9,
  vcpus: 2,
  memory: {
    currentBytes: null,
    maximumBytes: null,
    availableBytes: 4,
    usedBytes: 1,
    residentBytes: null,
  },
  disks: [],
  interfaces: [],
});

const setup = () => {
  let clock = 1_000_000;
  let cpu = 0;
  const open: { hostId: string; uuid: string }[] = [];
  const getMachineStats = jest.fn(
    async (_ref: { hostId: string; uuid: string }) => statsAt(clock, cpu),
  );
  const readHostResources = jest.fn(async () => ({
    collectedAt: new Date(clock),
    cpuCount: 4,
    cpu: { userNs: cpu * 1e9, kernelNs: 0, idleNs: cpu * 1e9, iowaitNs: 0 },
    memory: { totalKib: 8, freeKib: 2, buffersKib: 1, cachedKib: 1 },
  }));
  const model = {
    isVisible: (caller: Caller) => caller.scope === 'all',
    activeMachines: () => [a, b],
    withVcpus: (_ref: unknown, stats: MachineStats | null) => stats,
  } as unknown as InventoryReadModel;
  const consoles = {
    openMachines: () => open,
  } as unknown as ConsoleSessionService;
  const inventory = {
    getMachineStats,
    readHostResources,
  } as unknown as LibvirtInventoryPort;
  const service = new PulseHistoryService(model, consoles, inventory);
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  const step = async (seconds = 5, cpuSeconds = 5) => {
    clock += seconds * 1000;
    cpu += cpuSeconds;
    await service.tick(clock);
  };
  return {
    service,
    getMachineStats,
    readHostResources,
    open,
    step,
    now: () => clock,
  };
};

afterEach(() => jest.restoreAllMocks());

describe('PulseHistoryService', () => {
  it('samples a host on its first read and answers later reads from memory', async () => {
    const { service, getMachineStats, step, now } = setup();
    await service.read(admin, { machines: [{ hostId: 'h', uuid: a }] }, now());
    // Every active machine of the host, not only the one asked for.
    expect(getMachineStats).toHaveBeenCalledTimes(2);
    await step();
    const read = await service.read(
      admin,
      { machines: [{ hostId: 'h', uuid: a, history: true }] },
      now(),
    );
    expect(getMachineStats).toHaveBeenCalledTimes(4);
    expect(read.machines[0]).toMatchObject({
      cpu: 0.5,
      memory: 0.25,
      history: { cpu: [0.5], memory: [0.25] },
    });
  });

  it('keeps sampling for two minutes after the last read, then stops', async () => {
    const { service, getMachineStats, step, now } = setup();
    await service.read(admin, { machines: [{ hostId: 'h', uuid: a }] }, now());
    for (let index = 0; index < PULSE_LINGER_MS / 5_000; index += 1)
      await step();
    const calls = getMachineStats.mock.calls.length;
    await step();
    await step();
    expect(getMachineStats.mock.calls.length).toBe(calls);
  });

  it('keeps sampling a machine whose console is open, and only that machine', async () => {
    const { getMachineStats, open, step } = setup();
    open.push({ hostId: 'h', uuid: b });
    await step();
    await step();
    expect(getMachineStats.mock.calls.map(([ref]) => ref.uuid)).toEqual([b, b]);
  });

  it('gives hosts only to callers that see every machine', async () => {
    const { service, readHostResources, step, now } = setup();
    const empty = await service.read(
      owner,
      { machines: [{ hostId: 'h', uuid: a }], hosts: [{ hostId: 'h' }] },
      now(),
    );
    expect(empty).toEqual({ machines: [], hosts: [] });
    expect(readHostResources).not.toHaveBeenCalled();
    await service.read(
      admin,
      { machines: [], hosts: [{ hostId: 'h' }] },
      now(),
    );
    await step();
    const read = await service.read(
      admin,
      { machines: [], hosts: [{ hostId: 'h' }] },
      now(),
    );
    expect(read.hosts[0]).toMatchObject({ hostId: 'h', cpu: 0.5, memory: 0.5 });
  });
});
