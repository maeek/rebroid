import type { HostReading } from '@rebroid/core/host-metrics/host-reading';
import type { SerializedSqliteDataSource } from '../database/serialized-sqlite-data-source';
import type { AgentMetricsService } from './agent-metrics.service';
import { HostMetricsService } from './host-metrics.service';
import { openMetricDatabase } from './testing';

const reading: HostReading = {
  uptimeSeconds: 1_000,
  cpu: { count: 4, busyTicks: 5_000, totalTicks: 10_000 },
  memory: { totalBytes: 1_000, availableBytes: 400 },
  load: [1, 2, 3],
  network: null,
  disks: [],
  temperatures: [{ kind: 'cpu', sensor: 'k10temp Tctl', celsius: 61 }],
};

describe('HostMetricsService', () => {
  let db: SerializedSqliteDataSource;
  let service: HostMetricsService;
  const hostMetrics = jest.fn();

  beforeEach(async () => {
    jest.useFakeTimers({ now: 1_800_000_000_000, doNotFake: ['nextTick'] });
    hostMetrics.mockReset();
    db = await openMetricDatabase();
    service = new HostMetricsService(
      db,
      {
        current: () => ({
          keepHistory: true,
          sampleSeconds: 30,
          retentionDays: 7,
        }),
      },
      { hostMetrics } as unknown as AgentMetricsService,
      () => Promise.resolve(reading),
    );
    service.onApplicationBootstrap();
  });
  afterEach(async () => {
    service.onModuleDestroy();
    jest.useRealTimers();
    await db.destroy();
  });

  it('measures its own host and keeps it in the database', async () => {
    await jest.advanceTimersByTimeAsync(60_000);
    await expect(service.metrics('local', '1h')).resolves.toMatchObject({
      state: 'measured',
      retentionDays: 7,
      now: { memoryUsedBytes: 600, cpuCelsius: 61 },
      at: [expect.any(Number), expect.any(Number)],
      history: { cpuCelsius: [61, 61] },
    });
    expect(hostMetrics).not.toHaveBeenCalled();
  });

  it('asks the agent about another host, and stores nothing of it', async () => {
    hostMetrics.mockResolvedValue('its answer');
    await expect(service.metrics('other', '7d')).resolves.toBe('its answer');
    expect(hostMetrics).toHaveBeenCalledWith('other', '7d');
  });
});
