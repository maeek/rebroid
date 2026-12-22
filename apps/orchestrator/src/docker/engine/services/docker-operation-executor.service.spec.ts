import { Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import { isEngineUnavailable } from '../../../common/errors/engine-unavailable';
import { dockerResource } from '../utils/docker-mutation-queue';
import { DockerErrorClassifier } from './docker-error-classifier.service';
import type { DockerMetricsObserver } from './docker-metrics-observer.service';
import { DockerOperationExecutor } from './docker-operation-executor.service';

const docker = {} as Dockerode;

function setup(limits: { reads?: number; longOperations?: number } = {}) {
  const metrics = {
    configure: jest.fn(),
    queueDockerOperation: jest.fn(),
    recordDockerRetry: jest.fn(),
    observe: jest.fn(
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
    metrics as unknown as DockerMetricsObserver,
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
      (total, [, delta]: [string, number]) => total + delta,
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
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('read', () => {
    it('retries transient transport errors and records each retry', async () => {
      jest.useFakeTimers();
      const { executor, metrics, queued } = setup();
      const operation = jest
        .fn()
        .mockRejectedValueOnce(transient())
        .mockRejectedValueOnce(transient())
        .mockResolvedValue('inspected');

      const result = executor.read(operation, 'Inspect container abc');
      await jest.advanceTimersByTimeAsync(1_000);

      await expect(result).resolves.toBe('inspected');
      expect(operation).toHaveBeenCalledTimes(3);
      expect(metrics.recordDockerRetry.mock.calls).toEqual([
        ['container_inspect', 'ECONNRESET'],
        ['container_inspect', 'ECONNRESET'],
      ]);
      expect(queued()).toBe(0);
    });

    it('gives up after three attempts and does not retry other errors', async () => {
      jest.useFakeTimers();
      const { executor } = setup();
      const flaky = jest.fn().mockRejectedValue(transient());
      const failed = expect(executor.read(flaky)).rejects.toThrow(
        'socket hang up',
      );
      await jest.advanceTimersByTimeAsync(1_000);
      await failed;
      expect(flaky).toHaveBeenCalledTimes(3);

      const missing = jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('gone'), { statusCode: 404 }),
        );
      await expect(executor.read(missing)).rejects.toThrow('gone');
      expect(missing).toHaveBeenCalledTimes(1);
    });

    it('stops retrying once the caller cancels', async () => {
      jest.useFakeTimers();
      const { executor } = setup();
      const controller = new AbortController();
      const operation = jest.fn().mockImplementation(async () => {
        controller.abort(new Error('cancelled'));
        throw transient();
      });

      await expect(
        executor.read(operation, 'Docker read', { signal: controller.signal }),
      ).rejects.toThrow('cancelled');
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('limits concurrent reads and reports dispatch after admission', async () => {
      const { executor } = setup({ reads: 1 });
      const first = deferred<string>();
      const dispatched = jest.fn();
      const firstRead = executor.read(() => first.promise);
      const secondRead = executor.read(async () => 'second', 'Docker read', {
        onDispatched: dispatched,
      });
      await flush();
      expect(dispatched).not.toHaveBeenCalled();

      first.resolve('first');
      await expect(firstRead).resolves.toBe('first');
      await expect(secondRead).resolves.toBe('second');
      expect(dispatched).toHaveBeenCalledTimes(1);
    });

    it('aborts a queued read whose deadline expires before admission', async () => {
      const { executor, queued } = setup({ reads: 1 });
      const first = deferred();
      const firstRead = executor.read(() => first.promise);
      const operation = jest.fn();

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
    it('times out a dispatched read that Docker never answers and frees its slot', async () => {
      jest.useFakeTimers();
      const { executor, queued } = setup({ reads: 1 });
      let forwarded: AbortSignal | undefined;
      const hung = executor.read((signal) => {
        forwarded = signal;
        return new Promise<never>(() => undefined);
      }, 'Docker read');
      const next = executor.read(async () => 'next');
      const expectation = expect(hung).rejects.toBeInstanceOf(
        OperationDeadlineExceededError,
      );

      await jest.advanceTimersByTimeAsync(30_000);
      await expectation;
      expect(forwarded?.aborted).toBe(true);
      await expect(next).resolves.toBe('next');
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
    const notConnected = (code: string, syscall = 'connect') =>
      Object.assign(new Error(`${syscall} ${code}`), { code, syscall });

    it.each([
      ['a missing socket', notConnected('ENOENT')],
      ['a refused connection', notConnected('ECONNREFUSED')],
      ['an unknown host', notConnected('ENOTFOUND', 'getaddrinfo')],
      [
        'every address of a name refusing',
        new AggregateError([
          notConnected('ECONNREFUSED'),
          notConnected('ECONNREFUSED'),
        ]),
      ],
    ])('marks %s on every kind of operation', async (_name, error) => {
      const { executor } = setup();
      const fail = () => Promise.reject(error);
      for (const operation of [
        () => executor.read(fail),
        () => executor.readStats(fail),
        () => executor.mutate(fail),
        () => executor.longOperation('pull', 'Pull', docker, fail),
      ]) {
        // The same object: callers read its class, code and message.
        expect(await rejected(operation())).toBe(error);
      }
      expect(isEngineUnavailable(error)).toBe(true);
    });

    it('marks a reset only on a read, because a reset change may have been made', async () => {
      jest.useFakeTimers();
      const { executor } = setup();
      const changed = transient();
      expect(
        await rejected(executor.mutate(() => Promise.reject(changed))),
      ).toBe(changed);
      expect(isEngineUnavailable(changed)).toBe(false);

      const read = rejected(executor.read(() => Promise.reject(transient())));
      await jest.advanceTimersByTimeAsync(1_000);
      expect(isEngineUnavailable(await read)).toBe(true);
    });

    it('marks its own read timeout, not a deadline or cancellation of the caller', async () => {
      jest.useFakeTimers();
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

      await jest.advanceTimersByTimeAsync(30_000);
      expect(isEngineUnavailable(await own)).toBe(true);
      expect(isEngineUnavailable(await deadline)).toBe(false);
      expect(isEngineUnavailable(await cancelled)).toBe(false);
    });

    it('does not mark an answer from the engine', async () => {
      const { executor } = setup();
      const missing = Object.assign(new Error('gone'), { statusCode: 404 });
      expect(await rejected(executor.read(() => Promise.reject(missing)))).toBe(
        missing,
      );
      expect(isEngineUnavailable(missing)).toBe(false);
    });
  });

  describe('coalesceRead', () => {
    it('shares one in-flight read per key and starts a new one after it settles', async () => {
      const { executor } = setup();
      const pending = deferred<string>();
      const operation = jest
        .fn()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue('fresh');

      const first = executor.coalesceRead('images', operation);
      const second = executor.coalesceRead('images', operation);
      expect(second).toBe(first);
      pending.resolve('shared');
      await expect(first).resolves.toBe('shared');

      await expect(executor.coalesceRead('images', operation)).resolves.toBe(
        'fresh',
      );
      expect(operation).toHaveBeenCalledTimes(2);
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

    it('runs a mutation without resources alone', async () => {
      const { executor } = setup();
      const started: string[] = [];
      const scoped = deferred();
      const first = executor.mutate(
        async () => {
          started.push('scoped');
          await scoped.promise;
        },
        'Start container one',
        { resources: [dockerResource.container('one')] },
      );
      const hostWide = executor.mutate(async () => {
        started.push('host-wide');
      }, 'Prune images');
      await flush();
      expect(started).toEqual(['scoped']);

      scoped.resolve();
      await Promise.all([first, hostWide]);
      expect(started).toEqual(['scoped', 'host-wide']);
    });

    it('keeps the pending count accurate when a mutation fails', async () => {
      const { executor, queued } = setup();
      await expect(
        executor.mutate(() => Promise.reject(new Error('conflict'))),
      ).rejects.toThrow('conflict');
      expect(executor.hasPendingMutations).toBe(false);
      expect(queued()).toBe(0);
    });
  });

  describe('longOperation', () => {
    it('reports its own timeout and waits for cleanup when asked', async () => {
      jest.useFakeTimers();
      const { executor } = setup();
      let observedSignal!: AbortSignal;
      let cleaned = false;
      const result = executor.longOperation(
        'container_image_build',
        'Build image demo',
        docker,
        (_docker, signal) => {
          observedSignal = signal;
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () =>
              setTimeout(() => {
                cleaned = true;
                reject(signal.reason);
              }, 50),
            );
          });
        },
        200,
        { waitForCleanup: true },
      );
      const outcome = result.catch((error: Error) => error);

      await jest.advanceTimersByTimeAsync(200);
      expect(observedSignal.aborted).toBe(true);
      expect(executor.hasPendingDockerWork).toBe(true);
      await jest.advanceTimersByTimeAsync(50);

      const error = await outcome;
      expect(error).toMatchObject({
        name: 'DockerLongOperationTimeoutError',
        message: 'Build image demo timed out after 200ms.',
      });
      expect(cleaned).toBe(true);
      expect(executor.hasPendingDockerWork).toBe(false);
    });

    it('rejects with the deadline error when the caller supplied a deadline', async () => {
      jest.useFakeTimers();
      const { executor } = setup();
      const result = executor
        .longOperation(
          'container_exec',
          'Execute command',
          docker,
          (_docker, signal) =>
            new Promise((_resolve, reject) =>
              signal.addEventListener('abort', () => reject(signal.reason)),
            ),
          10_000,
          { deadline: new OperationDeadline(100) },
        )
        .catch((error: unknown) => error);

      await jest.advanceTimersByTimeAsync(100);
      await expect(result).resolves.toBeInstanceOf(
        OperationDeadlineExceededError,
      );
    });

    it('holds its slot until the operation settles after cancellation', async () => {
      const { executor } = setup({ longOperations: 1 });
      const controller = new AbortController();
      const settle = deferred();
      const started = jest.fn();
      const first = executor
        .longOperation(
          'container_image_gapps_worker',
          'Build GApps package',
          docker,
          () => {
            started();
            return settle.promise;
          },
          10_000,
          { signal: controller.signal, waitForCleanup: true },
        )
        .catch((error: unknown) => error);
      const second = jest.fn().mockResolvedValue('second');
      const queuedSecond = executor.longOperation(
        'container_exec',
        'Execute command',
        docker,
        second,
      );

      await flush();
      expect(started).toHaveBeenCalledTimes(1);
      controller.abort(new Error('cancelled'));
      await flush();
      expect(second).not.toHaveBeenCalled();

      settle.resolve();
      await expect(first).resolves.toMatchObject({ message: 'cancelled' });
      await expect(queuedSecond).resolves.toBe('second');
      expect(second).toHaveBeenCalledTimes(1);
    });
  });
});
