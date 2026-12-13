import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DataSource } from 'typeorm';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import {
  VolumeSizeHelperUnresponsiveError,
  type VolumeSizeMeasurement,
  type VolumeSizeResult,
} from './docker-volume-size-measurement.service';

const hour = 60 * 60_000;
const now = new Date('2026-12-13T12:00:00.000Z');

type Measure = (
  volumeNames: readonly string[],
) => Promise<VolumeSizeMeasurement>;

const measured = (names: readonly string[], bytes = 1_000) =>
  Promise.resolve<VolumeSizeMeasurement>({
    helperAvailable: true,
    results: new Map(
      names.map((name): [string, VolumeSizeResult] => [
        name,
        { status: 'measured', bytes },
      ]),
    ),
  });

async function open(volumes: string[]) {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [DockerVolumeSize],
    synchronize: true,
  }).initialize();
  const repository = db.getRepository(DockerVolumeSize);
  const inventory = {
    listVolumes: jest.fn(() =>
      Promise.resolve(volumes.map((name) => ({ name, createdAt: null }))),
    ),
  };
  const measure = jest.fn<ReturnType<Measure>, Parameters<Measure>>((names) =>
    measured(names),
  );
  const helperAvailable = jest.fn(() => Promise.resolve(true));
  const services: DockerVolumeSizeCacheService[] = [];
  const create = () => {
    const service = new DockerVolumeSizeCacheService(
      repository,
      inventory as never,
      { measure, helperAvailable } as never,
    );
    services.push(service);
    return service;
  };
  const close = async () => {
    for (const service of services) service.onModuleDestroy();
    await db.destroy();
  };
  return { repository, measure, helperAvailable, create, close };
}

/** Lets the measurement and its SQLite writes settle. */
const settle = async () => {
  for (let turn = 0; turn < 30; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('DockerVolumeSizeCacheService', () => {
  let close: (() => Promise<void>) | undefined;

  beforeEach(() => {
    jest.useFakeTimers({
      now,
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });

  afterEach(async () => {
    jest.useRealTimers();
    await close?.();
    close = undefined;
  });

  const fixture = async (volumes: string[]) => {
    const context = await open(volumes);
    close = context.close;
    return context;
  };

  it('never measures on its own: reads answer from the cache and leave unknown sizes unknown', async () => {
    const { create, measure, repository } = await fixture(['old', 'new']);
    await repository.save({
      volumeName: 'old',
      sizeBytes: 5_000,
      measuredAt: new Date(now.getTime() - 400 * 24 * hour),
    });
    const service = create();

    await expect(service.getCachedVolumeSizes(['old', 'new'])).resolves.toEqual(
      [
        {
          volumeName: 'old',
          bytes: 5_000,
          measuredAt: new Date(now.getTime() - 400 * 24 * hour).toISOString(),
          state: 'measured',
          failure: null,
        },
        {
          volumeName: 'new',
          bytes: null,
          measuredAt: null,
          state: 'unknown',
          failure: null,
        },
      ],
    );
    await jest.advanceTimersByTimeAsync(30 * 24 * hour);
    await settle();
    expect(measure).not.toHaveBeenCalled();
  });

  it('measures the requested volumes in the background and stores their sizes', async () => {
    const { create, measure, repository } = await fixture(['a', 'b', 'c']);
    const service = create();

    await expect(
      service.requestVolumeSizeMeasurement(['b', 'gone']),
    ).resolves.toEqual({ queued: true, volumeCount: 1 });
    await settle();

    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledWith(['b']);
    const [b] = await service.getCachedVolumeSizes(['b']);
    expect(b).toMatchObject({ bytes: 1_000, state: 'measured' });
    await expect(repository.findOneBy({ volumeName: 'b' })).resolves.toEqual(
      expect.objectContaining({ sizeBytes: 1_000 }),
    );
  });

  it('runs one measurement at a time, in bounded batches, and adds volumes requested meanwhile to it', async () => {
    const names = Array.from({ length: 10 }, (_, index) => `v${index}`);
    const { create, measure } = await fixture([...names, 'late']);
    let release!: () => void;
    measure.mockImplementationOnce(
      (batch) =>
        new Promise((resolve) => {
          release = () => resolve(measured(batch));
        }),
    );
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure.mock.calls[0][0]).toHaveLength(8);
    const sizes = await service.getCachedVolumeSizes(['v0', 'v9', 'late']);
    expect(sizes.map(({ state }) => state)).toEqual([
      'measuring',
      'measuring',
      'measuring',
    ]);

    await service.requestVolumeSizeMeasurement(['late', 'v0']);
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);

    release();
    await settle();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(measure.mock.calls[1][0]).toEqual(['v8', 'v9', 'late']);
    const after = await service.getCachedVolumeSizes(['v0', 'late']);
    expect(after.map(({ state }) => state)).toEqual(['measured', 'measured']);
  });

  it('marks only the volume that failed, with the reason, and keeps its last size', async () => {
    const { create, measure, repository } = await fixture(['ok', 'broken']);
    await repository.save({
      volumeName: 'broken',
      sizeBytes: 7_000,
      measuredAt: new Date(now.getTime() - hour),
    });
    measure.mockResolvedValueOnce({
      helperAvailable: true,
      results: new Map<string, VolumeSizeResult>([
        ['ok', { status: 'measured', bytes: 2_000 }],
        [
          'broken',
          {
            status: 'failed',
            reason: 'Docker could not mount this volume: no such file',
          },
        ],
      ]),
    });
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();

    await expect(
      service.getCachedVolumeSizes(['ok', 'broken']),
    ).resolves.toEqual([
      expect.objectContaining({
        bytes: 2_000,
        state: 'measured',
        failure: null,
      }),
      expect.objectContaining({
        bytes: 7_000,
        state: 'failed',
        failure: {
          reason: 'Docker could not mount this volume: no such file',
          failedAt: now.toISOString(),
        },
      }),
    ]);

    // A later successful measurement clears the failure.
    await service.requestVolumeSizeMeasurement(['broken']);
    await settle();
    const [broken] = await service.getCachedVolumeSizes(['broken']);
    expect(broken).toMatchObject({
      bytes: 1_000,
      state: 'measured',
      failure: null,
    });
  });

  it('measures volumes after one that took too long in the next batch', async () => {
    const { create, measure } = await fixture(['huge', 'after']);
    measure.mockResolvedValueOnce({
      helperAvailable: true,
      results: new Map<string, VolumeSizeResult>([
        ['huge', { status: 'failed', reason: 'Measuring took too long.' }],
      ]),
    });
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();

    expect(measure.mock.calls.map(([batch]) => batch)).toEqual([
      ['huge', 'after'],
      ['after'],
    ]);
    const sizes = await service.getCachedVolumeSizes(['huge', 'after']);
    expect(sizes.map(({ state }) => state)).toEqual(['failed', 'measured']);
  });

  it('stops the measurement when Docker does not start the helper, instead of waiting on every batch', async () => {
    const names = Array.from({ length: 12 }, (_, index) => `v${index}`);
    const { create, measure } = await fixture(names);
    measure.mockRejectedValueOnce(new VolumeSizeHelperUnresponsiveError());
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();

    expect(measure).toHaveBeenCalledTimes(1);
    const sizes = await service.getCachedVolumeSizes(['v0', 'v11']);
    expect(sizes[0]).toMatchObject({
      state: 'failed',
      failure: {
        reason: expect.stringContaining('Docker did not start'),
      },
    });
    expect(sizes[1]).toMatchObject({ state: 'unknown', failure: null });
  });

  it('forgets volumes that no longer exist', async () => {
    const { create, measure, repository } = await fixture(['kept']);
    await repository.save([
      { volumeName: 'kept', sizeBytes: 1, measuredAt: now },
      { volumeName: 'removed', sizeBytes: 1, measuredAt: now },
      { volumeName: 'vanished', sizeBytes: 1, measuredAt: now },
    ]);
    measure.mockResolvedValueOnce({
      helperAvailable: true,
      results: new Map<string, VolumeSizeResult>([
        ['kept', { status: 'missing' }],
      ]),
    });
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();

    await expect(repository.count()).resolves.toBe(0);
  });

  it('keeps sizes across restarts', async () => {
    const { create } = await fixture(['data']);
    const first = create();
    await first.requestVolumeSizeMeasurement();
    await settle();

    const [size] = await create().getCachedVolumeSizes(['data']);
    expect(size).toMatchObject({ bytes: 1_000, state: 'measured' });
  });

  it('refuses a measurement without a helper image and reports unknown sizes as unavailable', async () => {
    const { create, helperAvailable, measure, repository } = await fixture([
      'old',
      'new',
    ]);
    await repository.save({
      volumeName: 'old',
      sizeBytes: 9,
      measuredAt: now,
    });
    helperAvailable.mockResolvedValue(false);
    const service = create();

    await expect(service.requestVolumeSizeMeasurement()).rejects.toThrow(
      RequestRejectedError,
    );
    expect(measure).not.toHaveBeenCalled();
    const sizes = await service.getCachedVolumeSizes(['old', 'new']);
    expect(sizes.map(({ state }) => state)).toEqual([
      'measured',
      'unavailable',
    ]);
  });

  describe('measureAllVolumeSizes', () => {
    it('waits for every volume and reports how many it measured', async () => {
      const { create } = await fixture(['a', 'b']);

      await expect(create().measureAllVolumeSizes()).resolves.toEqual({
        measured: 2,
      });
    });

    it('fails naming the volumes it could not measure, after measuring the rest', async () => {
      const { create, measure } = await fixture(['ok', 'broken']);
      measure.mockResolvedValueOnce({
        helperAvailable: true,
        results: new Map<string, VolumeSizeResult>([
          ['ok', { status: 'measured', bytes: 2 }],
          ['broken', { status: 'failed', reason: 'no such file' }],
        ]),
      });
      const service = create();

      await expect(service.measureAllVolumeSizes()).rejects.toThrow(
        'Could not measure 1 of 2 Docker volumes: broken. The Volumes page shows why.',
      );
      const [ok] = await service.getCachedVolumeSizes(['ok']);
      expect(ok).toMatchObject({ bytes: 2, state: 'measured' });
    });

    it('fails when the measurement stopped early', async () => {
      const { create, measure } = await fixture(['a']);
      measure.mockRejectedValueOnce(new VolumeSizeHelperUnresponsiveError());

      await expect(create().measureAllVolumeSizes()).rejects.toThrow(
        'The volume size measurement stopped early: Docker did not start the volume size helper within 60 seconds.',
      );
    });
  });
});
