import { describe, it, expect, vi } from 'vitest';
import { shortenDelays } from '../../../../test/shorten-timers';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../contracts/operation-deadline';
import { isEngineUnavailable } from '../contracts/engine-unavailable';
import { dockerResource } from './docker-mutation-queue';
import { DockerErrorClassifier } from './docker-error-classifier';
import { DockerOperationExecutor } from './docker-operation-executor';
import type { EngineObserver } from './engine-observer';

function setup(limits: { reads?: number; longOperations?: number } = {}) {
  const metrics = {
    configure: vi.fn(),
    queueDockerOperation: vi.fn<(kind: string, delta: number) => void>(),
    recordDockerRetry: vi.fn(),
    observe: vi.fn(
      (
        _className: string,
        _operationName: string,
        _description: string,
        _transport: string,
        _slowMs: number,
        _isTimeout: unknown,
        operation: () => Promise<unknown>,
      ) => operation(),
    ),
  };
  const executor = new DockerOperationExecutor(
    new DockerErrorClassifier(),
    metrics as unknown as EngineObserver,
  );
  executor.configure({
    transport: 'local-socket',
    socketPath: '/var/run/docker.sock',
    remoteRequestTimeoutMs: 30_000,
    maxConcurrentReads: limits.reads ?? 4,
    maxConcurrentLongOperations: limits.longOperations ?? 1,
    slowRequestWarningMs: 60_000,
    longOperationTimeoutMs: 1_000,
  });
  const queued = () =>
    metrics.queueDockerOperation.mock.calls.reduce(
      (total, [, delta]) => total + delta,
      0,
    );
  return { executor, metrics, queued };
}

const transient = () =>
  Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

describe(DockerOperationExecutor.name, () => {
  describe('read', () => {
    it('aborts a queued read whose deadline expires before admission', async () => {
      const { executor, queued } = setup({ reads: 1 });
      const first = deferred();
      const firstRead = executor.read(() => first.promise);
      const operation = vi.fn();

      await expect(
        executor.read(operation, 'Docker read', {
          deadline: new OperationDeadline(0),
        }),
      ).rejects.toBeInstanceOf(OperationDeadlineExceededError);
      expect(operation).not.toHaveBeenCalled();
      first.resolve();
      await firstRead;
      expect(queued()).toBe(0);
    });
  });

  describe('engine availability', () => {
    const rejected = (operation: Promise<unknown>) =>
      operation.then(
        () => {
          throw new Error('Expected a rejection.');
        },
        (error: unknown) => error,
      );

    it('marks a reset only on a read, because a reset change may have been made', async () => {
      shortenDelays();
      vi.useFakeTimers();
      const { executor } = setup();
      const changed = transient();
      expect(
        await rejected(executor.mutate(() => Promise.reject(changed))),
      ).toBe(changed);
      expect(isEngineUnavailable(changed)).toBe(false);

      const read = rejected(executor.read(() => Promise.reject(transient())));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(isEngineUnavailable(await read)).toBe(true);
    });

    it('marks its own read timeout, not a deadline or cancellation of the caller', async () => {
      vi.useFakeTimers();
      const { executor } = setup();
      const silent = () => new Promise<never>(() => undefined);
      const controller = new AbortController();
      const own = rejected(executor.read(silent));
      const deadline = rejected(
        executor.read(silent, 'Docker read', {
          deadline: new OperationDeadline(1_000),
        }),
      );
      const cancelled = rejected(
        executor.read(silent, 'Docker read', { signal: controller.signal }),
      );
      controller.abort(new Error('cancelled'));

      await vi.advanceTimersByTimeAsync(30_000);
      expect(isEngineUnavailable(await own)).toBe(true);
      expect(isEngineUnavailable(await deadline)).toBe(false);
      expect(isEngineUnavailable(await cancelled)).toBe(false);
    });
  });

  describe('mutate', () => {
    it('runs mutations on different resources together and serializes the same resource', async () => {
      const { executor } = setup();
      const started: string[] = [];
      const gates = { a: deferred(), b: deferred(), a2: deferred() };
      const run = (name: keyof typeof gates, resource: string) =>
        executor.mutate(
          async () => {
            started.push(name);
            await gates[name].promise;
          },
          `Start container ${resource}`,
          { resources: [dockerResource.container(resource)] },
        );

      const a = run('a', 'one');
      const b = run('b', 'two');
      const a2 = run('a2', 'one');
      await flush();
      expect(started).toEqual(['a', 'b']);
      expect(executor.hasPendingMutations).toBe(true);

      gates.a.resolve();
      await a;
      await flush();
      expect(started).toEqual(['a', 'b', 'a2']);
      gates.b.resolve();
      gates.a2.resolve();
      await Promise.all([b, a2]);
      expect(executor.hasPendingMutations).toBe(false);
    });
  });
});
