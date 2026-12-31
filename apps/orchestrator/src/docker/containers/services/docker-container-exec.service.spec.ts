import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  DockerErrorClassifier,
  DockerOperationExecutor,
} from '@rebroid/engine-adapter';
import { DockerMetricsObserver } from '../../engine/services/docker-metrics-observer.service';
import { MetricsService } from '../../../metrics/metrics.service';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { DockerContainerExecService } from './docker-container-exec.service';

function setup() {
  const stream = new PassThrough();
  const exec = {
    start: vi.fn(async (options: { abortSignal: AbortSignal }) => {
      options.abortSignal.throwIfAborted();
      return stream;
    }),
    inspect: vi.fn().mockResolvedValue({ ExitCode: 0, Running: false }),
  };
  const create = vi.fn().mockResolvedValue(exec);
  const docker = {
    getContainer: () => ({ exec: create }),
    modem: { demuxStream: () => stream.resume() },
  } as unknown as Dockerode;
  const errors = new DockerErrorClassifier();
  const executor = new DockerOperationExecutor(
    errors,
    new DockerMetricsObserver(new MetricsService(), errors),
  );
  executor.configure({
    transport: 'local-socket',
    socketPath: null,
    maxConcurrentReads: 1,
    maxConcurrentLongOperations: 1,
    slowRequestWarningMs: 60_000,
    longOperationTimeoutMs: 30_000,
    remoteRequestTimeoutMs: 15_000,
  });
  const engine = {
    longOperation: <T>(
      name: string,
      description: string,
      operation: (docker: Dockerode, signal: AbortSignal) => Promise<T>,
      timeoutMs?: number,
      options?: DockerOperationOptions & { waitForCleanup?: boolean },
    ) =>
      executor.longOperation(
        name,
        description,
        docker,
        operation,
        timeoutMs,
        options,
      ),
  } as unknown as DockerEngineService;
  return {
    service: new DockerContainerExecService(engine),
    executor,
    docker,
    create,
    exec,
    stream,
  };
}

describe('Docker exec startup deadlines', () => {
  beforeEach(() => vi.useFakeTimers());

  it('keeps a cancelled admitted guest mutation owned until its stream exits', async () => {
    const { service, exec, stream } = setup();
    const controller = new AbortController();
    let settled = false;
    const command = service.run('container', ['sh', '-lc', 'start adbd'], {
      guestTimeoutMs: 1_000,
      signal: controller.signal,
    });
    const result = command
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(0);
    const reason = new Error('cancelled');
    controller.abort(reason);
    await vi.advanceTimersByTimeAsync(100);
    expect(exec.start.mock.calls[0][0].abortSignal.aborted).toBe(false);
    expect(settled).toBe(false);
    stream.end();
    expect(await result).toBe(reason);
  });
});

it('keeps timeoutMs-only exec execution-scoped for legacy callers', async () => {
  vi.useFakeTimers();
  try {
    const { service, executor, docker, create, stream } = setup();
    let release!: () => void;
    const first = executor.longOperation(
      'first',
      'First',
      docker,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(0);
    const command = service.run('container', ['legacy-command'], {
      timeoutMs: 1_000,
    });
    const result = expect(command).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(create).not.toHaveBeenCalled();
    release();
    await first;
    await vi.advanceTimersByTimeAsync(500);
    expect(create.mock.calls[0][0].Cmd).toEqual(['legacy-command']);
    stream.end();
    await result;
  } finally {
    vi.useRealTimers();
  }
});
