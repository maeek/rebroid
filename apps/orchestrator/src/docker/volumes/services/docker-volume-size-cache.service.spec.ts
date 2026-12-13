import { DataSource } from 'typeorm';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import type { DockerContainerLifecycleEvent } from '../../inventory/docker-inventory-events';
import type {
  VolumeSizeMeasurement,
  VolumeWriter,
} from './docker-volume-size-measurement.service';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const now = new Date('2026-12-13T12:00:00.000Z');

type Measure = (
  volumeNames: readonly string[],
) => Promise<VolumeSizeMeasurement>;
type Volume = { name: string; createdAt?: string | null };

const measured = (names: readonly string[], bytes = 1_000) =>
  Promise.resolve<VolumeSizeMeasurement>({
    helperAvailable: true,
    sizes: new Map(names.map((name) => [name, bytes])),
  });

async function fixture(volumes: Volume[]) {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [DockerVolumeSize],
    synchronize: true,
  }).initialize();
  const repository = db.getRepository(DockerVolumeSize);
  const listeners = new Set<(event: DockerContainerLifecycleEvent) => void>();
  const inventory = {
    listVolumes: jest.fn(() =>
      Promise.resolve(
        volumes.map(({ name, createdAt = null }) => ({ name, createdAt })),
      ),
    ),
    onContainerLifecycle: jest.fn(
      (listener: (event: DockerContainerLifecycleEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    ),
  };
  const writers: VolumeWriter[] = [];
  const measure = jest.fn<ReturnType<Measure>, Parameters<Measure>>((names) =>
    measured(names),
  );
  const measurement = {
    measure,
    listVolumeWriters: jest.fn(() => Promise.resolve([...writers])),
  };
  const emit = (event: DockerContainerLifecycleEvent) => {
    for (const listener of listeners) listener(event);
  };
  const create = () =>
    new DockerVolumeSizeCacheService(
      repository,
      inventory as never,
      measurement as never,
    );
  return { db, repository, measure, measurement, writers, emit, create };
}

const seed = (
  repository: Awaited<ReturnType<typeof fixture>>['repository'],
  volumeName: string,
  sizeBytes: number,
  ageMs: number,
) =>
  repository.save({
    volumeName,
    sizeBytes,
    measuredAt: new Date(now.getTime() - ageMs),
  });

/** Lets queued timers, the measurement and its SQLite writes settle. */
const settle = async (ms = 0) => {
  await jest.advanceTimersByTimeAsync(ms);
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('DockerVolumeSizeCacheService', () => {
  let cleanup: (() => Promise<void>) | undefined;

  beforeEach(() => {
    jest.useFakeTimers({
      now,
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });

  afterEach(async () => {
    jest.useRealTimers();
    await cleanup?.();
    cleanup = undefined;
  });

  const open = async (volumes: Array<string | Volume>) => {
    const context = await fixture(
      volumes.map((volume) =>
        typeof volume === 'string' ? { name: volume } : volume,
      ),
    );
    const services: DockerVolumeSizeCacheService[] = [];
    const create = () => {
      const service = context.create();
      services.push(service);
      return service;
    };
    cleanup = async () => {
      for (const service of services) service.onModuleDestroy();
      await context.db.destroy();
    };
    return { ...context, create };
  };

  it('answers from the cache at once and measures only volumes without a size, not idle ones that are hours old', async () => {
    const { repository, measure, create } = await open(['idle', 'missing']);
    await seed(repository, 'idle', 2_048, 5 * hour);
    const service = create();

    await expect(
      service.getCachedVolumeSizes(['idle', 'missing']),
    ).resolves.toEqual([
      {
        volumeName: 'idle',
        bytes: 2_048,
        measuredAt: new Date(now.getTime() - 5 * hour).toISOString(),
        state: 'measured',
      },
      {
        volumeName: 'missing',
        bytes: null,
        measuredAt: null,
        state: 'measuring',
      },
    ]);
    expect(measure).not.toHaveBeenCalled();

    await settle();

    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledWith(['missing']);
    await expect(
      service.getCachedVolumeSizes(['idle', 'missing']),
    ).resolves.toEqual([
      expect.objectContaining({ bytes: 2_048, state: 'measured' }),
      {
        volumeName: 'missing',
        bytes: 1_000,
        measuredAt: now.toISOString(),
        state: 'measured',
      },
    ]);
    await settle(day);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('keeps the size of a volume a running device writes as stale, and measures it after the device stops', async () => {
    const { repository, measure, writers, emit, create } = await open(['data']);
    await seed(repository, 'data', 10, day);
    writers.push({ id: 'device', running: true, volumes: ['data'] });
    const service = create();
    service.onApplicationBootstrap();

    await settle(30_001);
    expect(measure).not.toHaveBeenCalled();
    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 10, state: 'stale' }),
    ]);
    await settle(hour);
    expect(measure).not.toHaveBeenCalled();

    writers[0] = { id: 'device', running: false, volumes: ['data'] };
    emit({ id: 'device', action: 'die', labels: {} });
    await settle(30_001);

    expect(measure).toHaveBeenCalledWith(['data']);
    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 1_000, state: 'measured' }),
    ]);
  });

  it('measures a device that started and stopped between sweeps from its stop event', async () => {
    const { repository, measure, writers, emit, create } = await open(['data']);
    await seed(repository, 'data', 10, day);
    writers.push({ id: 'device', running: false, volumes: ['data'] });
    const service = create();
    service.onApplicationBootstrap();
    await settle(30_001);
    expect(measure).not.toHaveBeenCalled();

    emit({ id: 'device', action: 'start', labels: {} });
    emit({ id: 'device', action: 'die', labels: {} });
    await settle(30_001);
    expect(measure).toHaveBeenCalledWith(['data']);
  });

  it('ignores the size helper starting and stopping', async () => {
    const { measurement, emit, create } = await open(['data']);
    const service = create();
    service.onApplicationBootstrap();
    await settle(30_001);
    measurement.listVolumeWriters.mockClear();

    emit({
      id: 'helper',
      action: 'die',
      labels: { 'com.rebroid.component': 'volume-size-worker' },
    });
    await settle(30_001);
    expect(measurement.listVolumeWriters).not.toHaveBeenCalled();
  });

  it('measures the first size of a volume even while a device writes it', async () => {
    const { measure, writers, create } = await open(['data']);
    writers.push({ id: 'device', running: true, volumes: ['data'] });
    const service = create();

    await service.getCachedVolumeSizes(['data']);
    await settle();

    expect(measure).toHaveBeenCalledWith(['data']);
    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 1_000, state: 'stale' }),
    ]);
    await settle(hour);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('measures an idle size again after a week, and a volume created again since it was measured', async () => {
    const { repository, measure, create } = await open([
      'old',
      'week',
      {
        name: 'recreated',
        createdAt: new Date(now.getTime() - hour).toISOString(),
      },
    ]);
    await seed(repository, 'old', 1, 8 * day);
    await seed(repository, 'week', 1, 6 * day);
    await seed(repository, 'recreated', 1, 2 * hour);
    const service = create();
    service.onApplicationBootstrap();

    await expect(service.getCachedVolumeSizes(['old'])).resolves.toEqual([
      expect.objectContaining({ state: 'measuring' }),
    ]);
    await settle();
    expect(measure).toHaveBeenCalledWith(['old', 'recreated']);
  });

  it('measures bounded batches back to back, oldest first, and reports each batch as it finishes', async () => {
    const names = Array.from({ length: 10 }, (_, index) => `volume-${index}`);
    const { repository, measure, create } = await open(names);
    for (const [index, name] of names.entries()) {
      await seed(repository, name, 1, 8 * day + index * hour);
    }
    let finishSecond: (() => void) | undefined;
    measure
      .mockImplementationOnce((batch) => measured(batch))
      .mockImplementationOnce(
        (batch) =>
          new Promise((resolve) => {
            finishSecond = () => resolve(measured(batch));
          }),
      );
    const service = create();

    await service.getCachedVolumeSizes(names);
    await settle();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(measure.mock.calls[0][0]).toEqual([...names].reverse().slice(0, 8));
    expect(measure.mock.calls[1][0]).toEqual(['volume-1', 'volume-0']);
    const sizes = await service.getCachedVolumeSizes(names);
    expect(sizes.find((size) => size.volumeName === 'volume-9')).toEqual(
      expect.objectContaining({ bytes: 1_000, state: 'measured' }),
    );
    expect(sizes.find((size) => size.volumeName === 'volume-0')).toEqual(
      expect.objectContaining({ bytes: 1, state: 'measuring' }),
    );

    finishSecond?.();
    await settle();
    await expect(service.getCachedVolumeSizes(names)).resolves.toEqual(
      names.map(() => expect.objectContaining({ state: 'measured' })),
    );
    await settle(hour);
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it('stops measuring later batches once the service shuts down', async () => {
    const names = Array.from({ length: 10 }, (_, index) => `volume-${index}`);
    const { measure, create } = await open(names);
    let finishFirst: (() => void) | undefined;
    measure.mockImplementationOnce(
      (batch) =>
        new Promise((resolve) => {
          finishFirst = () => resolve(measured(batch));
        }),
    );
    const service = create();

    await service.getCachedVolumeSizes(names);
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    finishFirst?.();
    await settle(hour);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('answers reads from memory once the stored sizes are loaded', async () => {
    const { repository, create } = await open(['data']);
    await seed(repository, 'data', 2_048, hour);
    const service = create();
    await service.getCachedVolumeSizes(['data']);
    const find = jest.spyOn(repository, 'find');
    const findBy = jest.spyOn(repository, 'findBy');

    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 2_048, state: 'measured' }),
    ]);
    expect(find).not.toHaveBeenCalled();
    expect(findBy).not.toHaveBeenCalled();
  });

  it('keeps sizes across restarts and forgets volumes Docker no longer has', async () => {
    const { repository, measure, create } = await open(['kept']);
    await seed(repository, 'kept', 10, 2 * hour);
    await seed(repository, 'removed', 20, minute);
    create().requestVolumeSizeRefresh();
    await settle();

    const restarted = create();
    await expect(restarted.getCachedVolumeSizes(['kept'])).resolves.toEqual([
      expect.objectContaining({ bytes: 1_000, state: 'measured' }),
    ]);
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    await expect(repository.findOneBy({ volumeName: 'removed' })).resolves.toBe(
      null,
    );
  });

  it('runs one measurement at a time and starts the next no sooner than a minute later', async () => {
    const { measure, create } = await open(['data']);
    let finish: (() => void) | undefined;
    measure.mockImplementationOnce(
      (names) =>
        new Promise((resolve) => {
          finish = () => resolve(measured(names, 5));
        }),
    );
    const service = create();

    expect(service.requestVolumeSizeRefresh()).toEqual({ queued: true });
    await settle(1);
    service.requestVolumeSizeRefresh();
    service.requestVolumeSizeRefresh();
    await settle(10_000);
    expect(measure).toHaveBeenCalledTimes(1);
    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ state: 'measuring' }),
    ]);

    finish?.();
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    await settle(50_000);
    // The queued refresh measures again even though the size is current.
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it('lets an explicit refresh start at once after a sweep found nothing to measure', async () => {
    const { repository, measure, create } = await open(['data']);
    await seed(repository, 'data', 1, minute);
    const service = create();
    service.onApplicationBootstrap();

    // A zero-delay timer set during a fake tick fires a millisecond later.
    await settle(30_001);
    expect(measure).not.toHaveBeenCalled();
    service.requestVolumeSizeRefresh();
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('stops retrying automatically when the helper cannot measure, until asked', async () => {
    const { measure, create } = await open(['opaque']);
    measure.mockResolvedValue({ helperAvailable: true, sizes: new Map() });
    const service = create();

    await service.getCachedVolumeSizes(['opaque']);
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);

    await settle(2 * minute);
    await expect(service.getCachedVolumeSizes(['opaque'])).resolves.toEqual([
      { volumeName: 'opaque', bytes: null, measuredAt: null, state: 'unknown' },
    ]);
    await settle(2 * minute);
    expect(measure).toHaveBeenCalledTimes(1);

    service.requestVolumeSizeRefresh();
    await settle();
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it('reports sizes as unavailable without a helper image and stops asking until a refresh', async () => {
    const { repository, measure, create } = await open([
      'missing',
      'old',
      'current',
    ]);
    await seed(repository, 'old', 42, 8 * day);
    await seed(repository, 'current', 7, hour);
    measure.mockResolvedValue({ helperAvailable: false });
    const service = create();

    await service.getCachedVolumeSizes(['missing']);
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);

    await expect(
      service.getCachedVolumeSizes(['missing', 'old', 'current']),
    ).resolves.toEqual([
      {
        volumeName: 'missing',
        bytes: null,
        measuredAt: null,
        state: 'unavailable',
      },
      expect.objectContaining({ bytes: 42, state: 'unavailable' }),
      expect.objectContaining({ bytes: 7, state: 'measured' }),
    ]);
    await settle(5 * minute);
    expect(measure).toHaveBeenCalledTimes(1);

    service.requestVolumeSizeRefresh();
    await settle();
    expect(measure).toHaveBeenCalledTimes(2);
    await expect(service.getCachedVolumeSizes(['current'])).resolves.toEqual([
      expect.objectContaining({ bytes: 7, state: 'unavailable' }),
    ]);

    await settle(minute);
    measure.mockImplementation((names) => measured(names));
    service.requestVolumeSizeRefresh();
    await settle();
    expect(measure).toHaveBeenCalledTimes(3);
    await expect(service.getCachedVolumeSizes(['missing'])).resolves.toEqual([
      expect.objectContaining({ bytes: 1_000, state: 'measured' }),
    ]);
  });

  it('keeps the last size when a measurement fails', async () => {
    const { repository, measure, create } = await open(['data']);
    await seed(repository, 'data', 42, 8 * day);
    measure.mockRejectedValueOnce(new Error('Docker is unavailable'));
    const service = create();

    service.requestVolumeSizeRefresh();
    await settle();

    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 42, state: 'stale' }),
    ]);
  });
});
