import { describe, it, expect, vi } from 'vitest';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import { ConfigService } from '@nestjs/config';
import { DockerEngineService } from './docker-engine.service';
import { MetricsService } from '../../../metrics/metrics.service';

const createEngine = (
  overrides: Record<string, string | number> = {},
  metrics?: MetricsService,
) =>
  new DockerEngineService(
    {
      getOrThrow: (key: string) => {
        const values: Record<string, string | number> = {
          'app.docker.socketPath': '/var/run/docker.sock',
          'app.docker.requestTimeoutMs': 15_000,
          'app.docker.slowRequestWarningMs': 5_000,
          'app.docker.maxConcurrentReads': 2,
          'app.docker.longOperationTimeoutMs': 30_000,
          'app.docker.maxConcurrentLongOperations': 4,
          'app.docker.resourcePrefix': 'rebroid',
          ...overrides,
        };
        return values[key];
      },
      get: () => undefined,
    } as unknown as ConfigService,
    metrics,
  );

describe('DockerEngineService', () => {
  it.each([
    ['', 'local-socket', '/run/custom.sock'],
    [
      'unix:///run/docker%20engine.sock',
      'local-socket',
      '/run/docker engine.sock',
    ],
    ['tcp://docker.example:2375', 'remote', null],
  ])(
    'reports the effective socket path with DOCKER_HOST=%s',
    (host, transport, socketPath) => {
      vi.stubEnv('DOCKER_HOST', host);
      try {
        const metrics = new MetricsService();
        const engine = createEngine(
          { 'app.docker.socketPath': '/run/custom.sock' },
          metrics,
        );
        engine.setOperationLimits({
          ...engine.getOperationLimits(),
          maxConcurrentReads: 3,
        });

        expect(metrics.dockerSnapshot()).toMatchObject({
          transport,
          socketPath,
          limits: { maxConcurrentReads: 3 },
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('labels a resource with its machine, kind and installation', () => {
    expect(
      createEngine().labels({ kind: 'android', id: 'app-1' }, 'runtime'),
    ).toEqual({
      'com.rebroid.managed': 'true',
      'com.rebroid.application-id': 'app-1',
      'com.rebroid.kind': 'android',
      'com.rebroid.component': 'runtime',
      'com.rebroid.resource-prefix': 'rebroid',
    });
  });

  it('preserves a caller deadline abort instead of relabeling it as a legacy execution timeout', async () => {
    const engine = createEngine();
    const controller = new AbortController();
    const reason = new OperationDeadlineExceededError();
    const operation = engine.longOperation(
      'exec',
      'Container exec stream',
      async (_docker, signal) => {
        controller.abort(reason);
        signal.throwIfAborted();
      },
      5_000,
      { signal: controller.signal },
    );
    await expect(operation).rejects.toBe(reason);
    expect(engine.hasPendingDockerWork).toBe(false);
  });

  it('warns on slow local reads without destroying them', async () => {
    const metrics = new MetricsService();
    const engine = createEngine(
      { 'app.docker.slowRequestWarningMs': 1 },
      metrics,
    );

    await expect(
      engine.read(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return 'ok';
      }),
    ).resolves.toBe('ok');
    expect(metrics.dockerSnapshot().totals.slow).toBe(1);
  });

  it('sanitizes resource ids from dashboard error events', async () => {
    const metrics = new MetricsService();
    const engine = createEngine({}, metrics);
    const resourceId = 'a'.repeat(64);

    await expect(
      engine.mutate(async () => {
        throw new Error(`Container ${resourceId} failed.`);
      }),
    ).rejects.toThrow(resourceId);
    expect(metrics.dockerSnapshot().events[0]?.error).toBe(
      'Container <resource-id> failed.',
    );
  });
});

describe('Docker startup admission budgets', () => {
  it('expires a queued mutation without dispatching or incrementing inventory revision', async () => {
    vi.useFakeTimers();
    try {
      const engine = createEngine();
      let release!: () => void;
      const first = engine.mutate(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      await Promise.resolve();
      const revision = engine.currentInventoryRevision;
      const operation = vi.fn().mockResolvedValue(undefined);
      const queued = engine.mutate(operation, 'Connect container queued', {
        deadline: new OperationDeadline(100),
      });
      const rejected = expect(queued).rejects.toBeInstanceOf(
        OperationDeadlineExceededError,
      );
      await vi.advanceTimersByTimeAsync(100);
      await rejected;
      expect(operation).not.toHaveBeenCalled();
      expect(engine.currentInventoryRevision).toBe(revision);
      expect(engine.hasPendingMutations).toBe(true);
      release();
      await first;
      expect(engine.hasPendingMutations).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('preserves deadline classification when a scoped read expires during retry backoff', async () => {
  vi.useFakeTimers();
  try {
    const engine = createEngine();
    const operation = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('reset'), { code: 'ECONNRESET' }),
      );
    const read = engine.read(operation, 'Inspect container startup', {
      deadline: new OperationDeadline(100),
    });
    const rejected = expect(read).rejects.toBeInstanceOf(
      OperationDeadlineExceededError,
    );
    await vi.advanceTimersByTimeAsync(100);
    await rejected;
    expect(operation).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
