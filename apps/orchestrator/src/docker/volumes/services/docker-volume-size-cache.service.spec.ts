import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { DockerVolumeSizeCacheService } from './docker-volume-size-cache.service';
import {
  EngineError,
  type VolumeSizeResult,
} from '@rebroid/engine-adapter/contracts';

const hour = 60 * 60_000;
const now = new Date('2026-12-13T12:00:00.000Z');

type Measure = (
  volumeNames: readonly string[],
  signal?: AbortSignal,
) => Promise<VolumeSizeResult[]>;

const measured = (names: readonly string[], bytes = 1_000) =>
  Promise.resolve(
    names.map((name): VolumeSizeResult => ({
      name,
      outcome: { status: 'measured', bytes },
    })),
  );
const outcomes = (of: Record<string, VolumeSizeResult['outcome']>) =>
  Object.entries(of).map(([name, outcome]) => ({ name, outcome }));
const unresponsive = () =>
  new EngineError(
    'timeout',
    'Docker did not start the volume size helper within 60 seconds.',
  );
const agentId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';

async function open(volumes: string[]) {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [DockerVolumeSize],
    synchronize: true,
  }).initialize();
  const repository = db.getRepository(DockerVolumeSize);
  const measure = vi.fn<Measure>((names) => measured(names));
  const canMeasure = vi.fn(() => Promise.resolve());
  const volumesOf = (hostVolumes: string[]) => ({
    list: () => Promise.resolve(hostVolumes.map((name) => ({ name }))),
    measureSizes: async (
      _hostId: string,
      names: string[],
      signal?: AbortSignal,
    ) => {
      if (names.length > 0) return measure(names, signal);
      await canMeasure();
      return [];
    },
  });
  const remote = vi.fn(() => ({
    ports: { volumes: volumesOf(volumes) },
    inventory: { listVolumes: volumesOf(volumes).list },
  }));
  const agents = {
    ids: [agentId],
    hosts: () => agents.ids.map((id) => ({ id })),
    changed: () => {},
    subscribeHosts: (listener: () => void) => {
      agents.changed = listener;
      return () => {};
    },
  };
  const services: DockerVolumeSizeCacheService[] = [];
  const createAll = () => {
    const service = new DockerVolumeSizeCacheService(
      repository,
      { volumes: volumesOf(volumes) } as never,
      { remote } as never,
      agents as never,
    );
    service.onApplicationBootstrap();
    services.push(service);
    return service;
  };
  const create = () => createAll().of('local');
  const close = async () => {
    for (const service of services) service.onModuleDestroy();
    await db.destroy();
  };
  return {
    repository,
    measure,
    canMeasure,
    remote,
    agents,
    create,
    createAll,
    close,
  };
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
    vi.useFakeTimers({
      now,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await close?.();
    close = undefined;
  });

  const fixture = async (volumes: string[]) => {
    const context = await open(volumes);
    close = context.close;
    return context;
  };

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
      hostId: 'local',
      volumeName: 'broken',
      sizeBytes: 7_000,
      measuredAt: new Date(now.getTime() - hour),
    });
    measure.mockResolvedValueOnce(
      outcomes({
        ok: { status: 'measured', bytes: 2_000 },
        broken: {
          status: 'failed',
          reason: 'Docker could not mount this volume: no such file',
        },
      }),
    );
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
    measure.mockResolvedValueOnce(
      outcomes({
        huge: { status: 'failed', reason: 'Measuring took too long.' },
      }),
    );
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
    measure.mockRejectedValueOnce(unresponsive());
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
      { hostId: 'local', volumeName: 'kept', sizeBytes: 1, measuredAt: now },
      { hostId: 'local', volumeName: 'removed', sizeBytes: 1, measuredAt: now },
      {
        hostId: 'local',
        volumeName: 'vanished',
        sizeBytes: 1,
        measuredAt: now,
      },
    ]);
    measure.mockResolvedValueOnce(
      outcomes({
        kept: { status: 'missing' },
      }),
    );
    const service = create();

    await service.requestVolumeSizeMeasurement();
    await settle();

    await expect(repository.count()).resolves.toBe(0);
  });

  it('refuses a measurement without a helper image and reports unknown sizes as unavailable', async () => {
    const { create, canMeasure, measure, repository } = await fixture([
      'old',
      'new',
    ]);
    await repository.save({
      hostId: 'local',
      volumeName: 'old',
      sizeBytes: 9,
      measuredAt: now,
    });
    canMeasure.mockRejectedValue(new EngineError('refused', 'No helper.'));
    const service = create();

    await expect(service.requestVolumeSizeMeasurement()).rejects.toMatchObject({
      rejection: 'unavailable',
      code: 'volume_helper_unavailable',
      message: 'No helper.',
    });
    expect(measure).not.toHaveBeenCalled();
    const sizes = await service.getCachedVolumeSizes(['old', 'new']);
    expect(sizes.map(({ state }) => state)).toEqual([
      'measured',
      'unavailable',
    ]);
  });

  describe('the hosts of agents', () => {
    it('measures a volume of the same name on each host for itself', async () => {
      const { createAll, measure, repository } = await fixture(['data']);
      const service = createAll();
      measure.mockResolvedValueOnce(
        outcomes({ data: { status: 'measured', bytes: 5 } }),
      );
      await service.of(agentId).requestVolumeSizeMeasurement();
      await settle();

      const sizeOn = async (hostId: string) =>
        (await service.of(hostId).getCachedVolumeSizes(['data']))[0].bytes;
      expect(await sizeOn(agentId)).toBe(5);
      expect(await sizeOn('local')).toBeNull();

      await service.of('local').measureAllVolumeSizes();
      await service.of(agentId).forgetVolume('data');
      expect(await sizeOn('local')).toBe(1_000);
      expect(await repository.find()).toMatchObject([{ hostId: 'local' }]);
    });

    it('keeps what was measured while the agent is away', async () => {
      const { createAll, remote } = await fixture(['data']);
      const sizes = createAll().of(agentId);
      await sizes.measureAllVolumeSizes();
      remote.mockImplementation(() => {
        throw new EngineError('unavailable');
      });
      await expect(sizes.requestVolumeSizeMeasurement()).rejects.toMatchObject({
        code: 'container_engine_unavailable',
      });
      const [data] = await sizes.getCachedVolumeSizes(['data']);
      expect(data).toMatchObject({ bytes: 1_000, state: 'measured' });
    });

    it('forgets a removed host, and none while the agents are off', async () => {
      const { createAll, agents, repository } = await fixture(['data']);
      const service = createAll();
      await service.of(agentId).measureAllVolumeSizes();
      await service.of('local').measureAllVolumeSizes();

      agents.ids = [];
      agents.changed();
      await settle();
      expect(await repository.count()).toBe(2);

      agents.ids = ['another'];
      agents.changed();
      await settle();
      expect(await repository.find()).toMatchObject([{ hostId: 'local' }]);
    });
  });

  describe('forgetVolume', () => {
    it('drops a removed volume from the queue and the cache', async () => {
      const { create, repository } = await fixture(['gone']);
      await repository.save({
        hostId: 'local',
        volumeName: 'gone',
        sizeBytes: 5,
        measuredAt: new Date(now.getTime() - hour),
      });
      const service = create();

      await service.forgetVolume('gone');
      await expect(repository.findOneBy({ volumeName: 'gone' })).resolves.toBe(
        null,
      );
      const [gone] = await service.getCachedVolumeSizes(['gone']);
      expect(gone).toMatchObject({ bytes: null, state: 'unknown' });
    });
  });

  describe('cancelVolumeSizeMeasurement', () => {
    /** Runs until the signal aborts, like a helper still walking its volumes. */
    const untilAborted: Measure = (_names, signal) =>
      new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      });

    it('does not requeue unattempted volumes when stopped while storing results', async () => {
      const { create, measure, repository } = await fixture(['a', 'b']);
      measure.mockResolvedValueOnce(
        outcomes({
          a: { status: 'measured', bytes: 2 },
        }),
      );
      let releaseSave!: () => void;
      const save = repository.save.bind(repository);
      vi.spyOn(repository, 'save').mockImplementationOnce(((
        ...args: Parameters<typeof save>
      ) =>
        new Promise<void>((resolve) => (releaseSave = resolve)).then(() =>
          save(...args),
        )) as typeof repository.save);
      const service = create();

      await service.requestVolumeSizeMeasurement();
      await settle();
      expect(releaseSave).toBeDefined();
      expect(service.cancelVolumeSizeMeasurement()).toEqual({
        cancelled: true,
        volumeCount: 2,
      });
      releaseSave();
      await settle();

      expect(measure).toHaveBeenCalledTimes(1);
      expect(service.isMeasuring('b')).toBe(false);
      const [b] = await service.getCachedVolumeSizes(['b']);
      expect(b.state).toBe('unknown');
    });

    it('reports nothing to stop when no measurement runs', async () => {
      const { create } = await fixture(['a']);

      expect(create().cancelVolumeSizeMeasurement()).toEqual({
        cancelled: false,
        volumeCount: 0,
      });
    });

    it('fails a scheduled measurement that an administrator stopped', async () => {
      const { create, measure } = await fixture(['a']);
      measure.mockImplementationOnce(untilAborted);
      const service = create();

      const run = service.measureAllVolumeSizes();
      await settle();
      service.cancelVolumeSizeMeasurement();

      await expect(run).rejects.toThrow(
        'The volume size measurement stopped early: An administrator stopped it.',
      );
    });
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
      measure.mockResolvedValueOnce(
        outcomes({
          ok: { status: 'measured', bytes: 2 },
          broken: { status: 'failed', reason: 'no such file' },
        }),
      );
      const service = create();

      await expect(service.measureAllVolumeSizes()).rejects.toThrow(
        'Could not measure 1 of 2 Docker volumes: broken. The Volumes page shows why.',
      );
      const [ok] = await service.getCachedVolumeSizes(['ok']);
      expect(ok).toMatchObject({ bytes: 2, state: 'measured' });
    });

    it('fails when the measurement stopped early', async () => {
      const { create, measure } = await fixture(['a']);
      measure.mockRejectedValueOnce(unresponsive());

      await expect(create().measureAllVolumeSizes()).rejects.toThrow(
        'The volume size measurement stopped early: Docker did not start the volume size helper within 60 seconds.',
      );
    });
  });
});
