import type { DockerResourceRuntimePort } from '../docker/contracts/docker-resource-runtime.port';
import { markEngineUnavailable } from '../common/errors/engine-unavailable';
import { SystemResourcesService } from './system-resources.service';

const createService = (
  docker: Partial<DockerResourceRuntimePort>,
  installed = true,
): SystemResourcesService =>
  new SystemResourcesService(
    docker as DockerResourceRuntimePort,
    {
      isInstalled: () => installed,
    } as never,
  );

const baseDocker = {
  hostCapacity: jest.fn().mockResolvedValue({
    memoryBytes: 1024,
    cpuCores: 2,
    dockerRootDir: null,
  }),
  listManagedContainers: jest.fn().mockResolvedValue([]),
  getManagedContainerResourceUsage: jest.fn().mockResolvedValue({
    cpuUsagePercent: 0,
    memoryUsageBytes: 0,
    collectedAt: null,
    sampledContainers: 0,
  }),
};

describe('SystemResourcesService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('returns managed container counts and resource usage without Docker df', async () => {
    const service = createService({
      ...baseDocker,
      listManagedContainers: jest.fn().mockResolvedValue([
        {
          id: 'running-container-id',
          name: 'rebroid-running',
          state: 'running',
          status: 'Up 1 minute',
        },
        {
          id: 'stopped-container-id',
          name: 'rebroid-stopped',
          state: 'exited',
          status: 'Exited',
        },
      ]),
      getManagedContainerResourceUsage: jest.fn().mockResolvedValue({
        cpuUsagePercent: 12.5,
        memoryUsageBytes: 256,
        collectedAt: '2026-10-01T00:00:00.000Z',
        sampledContainers: 1,
      }),
    });

    await expect(service.getUsage()).resolves.toMatchObject({
      hostMemoryBytes: 1024,
      hostCpuCores: 2,
      containersTotal: 2,
      containersRunning: 1,
      containersStopped: 1,
      managedContainersCpuUsagePercent: 12.5,
      managedContainersMemoryUsageBytes: 256,
      containerStatsCollectedAt: '2026-10-01T00:00:00.000Z',
      containerStatsSampled: 1,
      containers: [
        {
          id: 'running-container-id',
          name: 'rebroid-running',
          state: 'running',
          status: 'Up 1 minute',
        },
        {
          id: 'stopped-container-id',
          name: 'rebroid-stopped',
          state: 'exited',
          status: 'Exited',
        },
      ],
    });
  });

  const noUsage = {
    hostMemoryBytes: null,
    hostCpuCores: null,
    dockerRootAvailableBytes: null,
    containersTotal: 0,
    containersRunning: 0,
    containersStopped: 0,
    managedContainersCpuUsagePercent: 0,
    managedContainersMemoryUsageBytes: 0,
    containerStatsCollectedAt: null,
    containerStatsSampled: 0,
    containers: [],
  };
  const noCapacity = { hostMemoryBytes: null, hostCpuCores: null };

  it('says there is no engine without asking for one', async () => {
    const hostCapacity = jest.fn();
    const listManagedContainers = jest.fn();
    const service = createService(
      { ...baseDocker, hostCapacity, listManagedContainers },
      false,
    );

    const unavailable = 'feature_unsupported';
    await expect(service.getUsage()).resolves.toEqual({
      ...noUsage,
      unavailable,
    });
    await expect(service.getCapacity()).resolves.toEqual({
      ...noCapacity,
      unavailable,
    });
    expect(hostCapacity).not.toHaveBeenCalled();
    expect(listManagedContainers).not.toHaveBeenCalled();
  });

  it('names an engine that cannot be reached or does not answer in time', async () => {
    const unavailable = 'container_engine_unavailable';
    const refused = new Error('connect ECONNREFUSED');
    markEngineUnavailable(refused);
    const unreachable = createService({
      ...baseDocker,
      hostCapacity: jest.fn().mockRejectedValue(refused),
    });
    await expect(unreachable.getUsage()).resolves.toEqual({
      ...noUsage,
      unavailable,
    });
    await expect(unreachable.getCapacity()).resolves.toEqual({
      ...noCapacity,
      unavailable,
    });

    jest.useFakeTimers();
    const silent = createService({
      ...baseDocker,
      hostCapacity: () => new Promise<never>(() => undefined),
    });
    const usage = silent.getUsage();
    const capacity = silent.getCapacity();
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(usage).resolves.toEqual({ ...noUsage, unavailable });
    await expect(capacity).resolves.toEqual({ ...noCapacity, unavailable });
  });

  it('keeps the capacity it knows while the engine does not answer', async () => {
    const silent = new Error('silent');
    markEngineUnavailable(silent);
    const service = createService({
      ...baseDocker,
      listManagedContainers: jest.fn().mockRejectedValue(silent),
    });
    await expect(service.getUsage()).resolves.toEqual({
      ...noUsage,
      hostMemoryBytes: 1024,
      hostCpuCores: 2,
      unavailable: 'container_engine_unavailable',
    });
  });

  it('still fails when the engine answers with an error', async () => {
    const service = createService({
      ...baseDocker,
      hostCapacity: jest.fn().mockRejectedValue(new Error('engine failed')),
    });
    await expect(service.getUsage()).rejects.toThrow('engine failed');
    await expect(service.getCapacity()).rejects.toThrow('engine failed');
  });

  it('coalesces concurrent resource snapshots', async () => {
    let resolveContainers!: (value: []) => void;
    const containersGate = new Promise<[]>((resolve) => {
      resolveContainers = resolve;
    });
    const docker = {
      ...baseDocker,
      listManagedContainers: jest.fn().mockReturnValue(containersGate),
    };
    const service = createService(docker);

    const first = service.getUsage();
    const second = service.getUsage();
    await Promise.resolve();

    expect(docker.listManagedContainers).toHaveBeenCalledTimes(1);

    resolveContainers([]);
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
  });

  it('collects the new inventory for callers that arrive after a revision change', async () => {
    let resolveContainers!: (containers: []) => void;
    const held = new Promise<[]>((resolve) => {
      resolveContainers = resolve;
    });
    let revision = 0;
    const listManagedContainers = jest
      .fn()
      .mockReturnValueOnce(held)
      .mockResolvedValue([{ id: 'new', state: 'running' }]);
    const service = createService({
      ...baseDocker,
      get inventoryRevision() {
        return revision;
      },
      listManagedContainers,
    });
    const old = service.getUsage();
    revision++;
    const next = service.getUsage();
    expect(listManagedContainers).toHaveBeenCalledTimes(1);
    resolveContainers([]);
    await expect(old).resolves.toMatchObject({ containersTotal: 0 });
    await expect(next).resolves.toMatchObject({ containersTotal: 1 });
    expect(listManagedContainers).toHaveBeenCalledTimes(2);
  });

  it('falls back to zeroed live stats when Docker stats collection fails', async () => {
    const service = createService({
      ...baseDocker,
      getManagedContainerResourceUsage: jest
        .fn()
        .mockRejectedValue(new Error('stats failed')),
    });

    await expect(service.getUsage()).resolves.toMatchObject({
      managedContainersCpuUsagePercent: 0,
      managedContainersMemoryUsageBytes: 0,
      containerStatsCollectedAt: null,
      containerStatsSampled: 0,
    });
  });
});
