import { DataSource } from 'typeorm';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';

const minute = 60_000;
const now = new Date('2026-12-13T12:00:00.000Z');

type Measure = (volumeNames: readonly string[]) => Promise<Map<string, number>>;

async function fixture(volumeNames: string[]) {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [DockerVolumeSize],
    synchronize: true,
  }).initialize();
  const repository = db.getRepository(DockerVolumeSize);
  const inventory = {
    listVolumes: jest.fn(() =>
      Promise.resolve(volumeNames.map((name) => ({ name }))),
    ),
  };
  const measure = jest.fn<ReturnType<Measure>, Parameters<Measure>>((names) =>
    Promise.resolve(new Map(names.map((name) => [name, 1_000]))),
  );
  const create = () =>
    new DockerVolumeSizeCacheService(
      repository,
      inventory as never,
      { measure } as never,
    );
  return { db, repository, inventory, measure, create, volumeNames };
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

  const open = async (volumeNames: string[]) => {
    const context = await fixture(volumeNames);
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

  it('answers from the cache at once and measures stale and missing volumes in the background', async () => {
    const { repository, measure, create } = await open([
      'fresh',
      'stale',
      'missing',
    ]);
    await seed(repository, 'fresh', 2_048, 5 * minute);
    await seed(repository, 'stale', 4_096, 2 * 60 * minute);
    const service = create();

    await expect(
      service.getCachedVolumeSizes(['fresh', 'stale', 'missing']),
    ).resolves.toEqual([
      {
        volumeName: 'fresh',
        bytes: 2_048,
        measuredAt: new Date(now.getTime() - 5 * minute).toISOString(),
        state: 'measured',
      },
      {
        volumeName: 'stale',
        bytes: 4_096,
        measuredAt: new Date(now.getTime() - 2 * 60 * minute).toISOString(),
        state: 'measuring',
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
    expect(measure).toHaveBeenCalledWith(['stale', 'missing']);
    await expect(
      service.getCachedVolumeSizes(['fresh', 'stale', 'missing']),
    ).resolves.toEqual([
      expect.objectContaining({ bytes: 2_048, state: 'measured' }),
      {
        volumeName: 'stale',
        bytes: 1_000,
        measuredAt: now.toISOString(),
        state: 'measured',
      },
      expect.objectContaining({ bytes: 1_000, state: 'measured' }),
    ]);
  });

  it('keeps sizes across restarts and forgets volumes Docker no longer has', async () => {
    const { repository, measure, create } = await open(['kept']);
    await seed(repository, 'kept', 10, 2 * 60 * minute);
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
          finish = () => resolve(new Map(names.map((name) => [name, 5])));
        }),
    );
    const service = create();

    expect(service.requestVolumeSizeRefresh()).toEqual({ queued: true });
    await settle();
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
    // The queued refresh measures again even though the size is fresh.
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

  it('stops retrying automatically when the engine cannot measure, until asked', async () => {
    const { measure, create } = await open(['opaque']);
    measure.mockResolvedValue(new Map());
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

  it('keeps the last size when a measurement fails', async () => {
    const { repository, measure, create } = await open(['data']);
    await seed(repository, 'data', 42, 2 * 60 * minute);
    measure.mockRejectedValueOnce(new Error('Docker is unavailable'));
    const service = create();

    service.requestVolumeSizeRefresh();
    await settle();

    await expect(service.getCachedVolumeSizes(['data'])).resolves.toEqual([
      expect.objectContaining({ bytes: 42, state: 'stale' }),
    ]);
  });
});
