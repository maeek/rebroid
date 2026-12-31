import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { RunningContainerUsage } from '@rebroid/engine-adapter/contracts';
import type { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import type { DockerPlatformContainersPort } from '../../docker/contracts/docker-platform-containers.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { openMetricDatabase } from '../../host-metrics/testing';
import { hostEnginesOver } from '../hosts/testing/host-engines';
import { ContainerMetricsService } from './container-metrics.service';

const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const usage: RunningContainerUsage = {
  id: 'one',
  cpuUsagePercent: 12,
  memoryUsageBytes: 500,
  memoryLimitBytes: 1_000,
  networkRxBytes: 1,
  networkTxBytes: 1,
  blockReadBytes: 1,
  blockWrittenBytes: 1,
  collectedAt: new Date().toISOString(),
};

describe('ContainerMetricsService', () => {
  let db: SerializedSqliteDataSource;
  let service: ContainerMetricsService;
  const isEnabled = vi.fn();
  const measureOwn = vi.fn();
  const listRemote = vi.fn();
  const containerUsage = vi.fn();
  const containerMetrics = vi.fn();

  beforeEach(async () => {
    vi.resetAllMocks();
    isEnabled.mockReturnValue(true);
    measureOwn.mockResolvedValue([usage]);
    listRemote.mockResolvedValue([{ id: 'far-away', names: ['web'] }]);
    db = await openMetricDatabase();
    const containers = {
      listPlatformContainers: () =>
        Promise.resolve([{ id: 'one', names: ['web'] }]),
      measurePlatformContainers: measureOwn,
    };
    service = new ContainerMetricsService(
      db,
      {
        current: () => ({
          keepHistory: true,
          sampleSeconds: 30,
          retentionDays: 7,
        }),
      },
      { isEnabled } as unknown as FeatureFlagsService,
      containers as unknown as DockerPlatformContainersPort,
      hostEnginesOver({
        containers,
        hosts: {
          remote: () => ({ inventory: { listContainers: listRemote } }),
        },
      }),
      { containerUsage, containerMetrics },
    );
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  it('keeps what its own containers used in the database', async () => {
    await service.sample();
    const { history, retentionDays } = await service.metrics(
      'local',
      'one',
      '1h',
    );
    expect(history.cpuPercent).toEqual([12]);
    expect(retentionDays).toBe(7);
    await expect(
      service.withUsage('local', [{ id: 'one' }, { id: 'off' }]),
    ).resolves.toEqual([
      { id: 'one', usage: { cpuPercent: 12, memoryBytes: 500 } },
      { id: 'off', usage: null },
    ]);
  });

  it('asks the agent of another host by the name of the container', async () => {
    containerMetrics.mockResolvedValue('its answer');
    await expect(service.metrics(remote, 'far', '7d')).resolves.toBe(
      'its answer',
    );
    expect(containerMetrics).toHaveBeenCalledWith(remote, 'web', '7d');
  });

  it('waits for an agent once, and then renews its answer behind the list', async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    const cpu = async () =>
      (await service.withUsage(remote, [{ id: 'far' }]))[0].usage?.cpuPercent;
    const answer = (cpuPercent: number) =>
      containerUsage.mockResolvedValue([
        { id: 'far', cpuPercent, memoryBytes: 1 },
      ]);
    answer(1);
    await expect(Promise.all([cpu(), cpu()])).resolves.toEqual([1, 1]);
    expect(containerUsage).toHaveBeenCalledTimes(1);

    answer(2);
    clock.mockReturnValue(start + 10_000);
    await expect(cpu()).resolves.toBe(1);
    expect(containerUsage).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(start + 20_000);
    await expect(cpu()).resolves.toBe(1);
    await expect(cpu()).resolves.toBe(2);
    expect(containerUsage).toHaveBeenCalledTimes(2);

    // Too old to be shown at all.
    answer(3);
    clock.mockReturnValue(start + 200_000);
    await expect(cpu()).resolves.toBe(3);
  });

  it('asks no engine while Docker is off', async () => {
    isEnabled.mockReturnValue(false);
    await service.sample();
    expect(measureOwn).not.toHaveBeenCalled();
  });
});
