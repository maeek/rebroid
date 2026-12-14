import type { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { PassThrough } from 'node:stream';
import type { DockerEnginePort } from '../../engine/docker-engine.port';
import type { DockerGappsWorkerRequest } from '../../contracts/docker-gapps-worker.port';
import { DockerOperationExecutor } from '../../engine/services/docker-operation-executor.service';
import { DockerGappsWorkerService } from './docker-gapps-worker.service';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const setup = (timeoutMs = 60_000) => {
  const logs = new PassThrough();
  const archive = new PassThrough();
  const container = {
    id: 'worker',
    start: jest.fn().mockResolvedValue(undefined),
    logs: jest.fn().mockResolvedValue(logs),
    wait: jest.fn().mockResolvedValue({ StatusCode: 0 }),
    getArchive: jest.fn().mockResolvedValue(archive),
    kill: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
    inspect: jest.fn().mockResolvedValue({
      Config: {
        Labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.component': 'gapps-patch-worker',
          'com.rebroid.image-build-job': 'job-1',
        },
      },
    }),
  };
  const createContainer = jest.fn().mockResolvedValue(container);
  const listContainers = jest.fn();
  const getContainer = jest.fn().mockReturnValue(container);
  const docker = {
    createContainer,
    listContainers,
    getContainer,
  } as unknown as Dockerode;
  const read = jest.fn();
  const executor = new DockerOperationExecutor(
    {} as never,
    {
      configure: jest.fn(),
      queueDockerOperation: jest.fn(),
      observe: (...args: unknown[]) =>
        (args.at(-1) as () => Promise<unknown>)(),
    } as never,
  );
  executor.configure({
    transport: 'local-socket',
    socketPath: null,
    maxConcurrentReads: 1,
    maxConcurrentLongOperations: 1,
    slowRequestWarningMs: 60_000,
    longOperationTimeoutMs: timeoutMs,
    remoteRequestTimeoutMs: 60_000,
  });
  const engine: Pick<
    DockerEnginePort,
    | 'docker'
    | 'read'
    | 'longOperation'
    | 'isDockerNotFound'
    | 'isTransientDockerTransportError'
  > = {
    docker,
    read: (operation, description, options) => {
      read(operation, description, options);
      return operation(
        options?.deadline
          ? AbortSignal.timeout(options.deadline.remainingMs())
          : undefined,
      );
    },
    longOperation: (name, description, operation, _timeout, options) =>
      executor.longOperation(
        name,
        description,
        docker,
        operation,
        timeoutMs,
        options,
      ),
    isDockerNotFound: () => false,
    isTransientDockerTransportError: (error) =>
      error instanceof Error && error.message === 'connection reset',
  };
  const worker = new DockerGappsWorkerService(
    engine as DockerEnginePort,
    {
      getOrThrow: () => 60_000,
    } as unknown as ConfigService,
  );
  const cancellation = new AbortController();
  const request: DockerGappsWorkerRequest = {
    image: 'worker:test',
    jobId: 'job-1',
    androidVersion: '16',
    recipe: 'android-generic',
    sourceRepository: 'repo',
    sourceRevision: 'revision',
    signal: cancellation.signal,
    onLog: jest.fn(),
    consumeArchive: jest.fn(),
  };
  return {
    worker,
    request,
    container,
    logs,
    archive,
    createContainer,
    listContainers,
    getContainer,
    read,
    cancellation,
    executor,
    docker,
  };
};

describe('DockerGappsWorkerService cancellation and cleanup', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('passes only the selected recipe and source to an unprivileged worker', async () => {
    const { worker, request, createContainer } = setup();
    await worker.run(request);
    expect(createContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        User: '10001:10001',
        Env: [
          'GAPPS_RECIPE=android-generic',
          'SOURCE_REPOSITORY=repo',
          'SOURCE_REVISION=revision',
        ],
        HostConfig: expect.objectContaining({
          CapDrop: ['ALL'],
          SecurityOpt: ['no-new-privileges:true'],
        }),
      }),
    );
  });

  it('does not create a container after cancellation before admission', async () => {
    const { worker, request, cancellation, createContainer } = setup();
    cancellation.abort(new Error('job cancelled'));
    await expect(worker.run(request)).rejects.toThrow('job cancelled');
    expect(createContainer).not.toHaveBeenCalled();
  });

  it('holds its operation slot until a late create is removed after timeout', async () => {
    jest.useFakeTimers();
    const { worker, request, container, createContainer, executor, docker } =
      setup(10);
    const entered = deferred();
    const release = deferred();
    createContainer.mockImplementation(async () => {
      entered.resolve();
      await release.promise;
      return container;
    });
    const rejected = expect(worker.run(request)).rejects.toThrow(
      'timed out after 10ms',
    );
    await entered.promise;
    await jest.advanceTimersByTimeAsync(10);
    const nextOperation = jest.fn().mockResolvedValue(undefined);
    const next = executor.longOperation(
      'next',
      'Next operation',
      docker,
      nextOperation,
    );
    expect(executor.hasPendingDockerWork).toBe(true);
    expect(nextOperation).not.toHaveBeenCalled();
    release.resolve();
    await rejected;
    await next;
    expect(container.start).not.toHaveBeenCalled();
    expect(container.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
    expect(container.remove.mock.invocationCallOrder[0]).toBeLessThan(
      nextOperation.mock.invocationCallOrder[0],
    );
  });

  it('force-removes the worker when cancellation interrupts wait and kill fails', async () => {
    const { worker, request, cancellation, container, logs } = setup();
    const entered = deferred();
    container.kill.mockRejectedValue(new Error('kill failed'));
    container.wait.mockImplementation(() => {
      entered.resolve();
      return new Promise(() => undefined);
    });
    const rejected = expect(worker.run(request)).rejects.toThrow(
      'job cancelled',
    );
    await entered.promise;
    cancellation.abort(new Error('job cancelled'));
    await rejected;
    expect(container.kill).toHaveBeenCalled();
    expect(container.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
    expect(logs.destroyed).toBe(true);
    expect(container.getArchive).not.toHaveBeenCalled();
  });

  it('closes the archive and removes the container on cancellation during transfer', async () => {
    const { worker, request, cancellation, container, archive } = setup();
    const entered = deferred();
    request.consumeArchive = (_stream, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
        entered.resolve();
      });
    const rejected = expect(worker.run(request)).rejects.toThrow(
      'job cancelled',
    );
    await entered.promise;
    cancellation.abort(new Error('job cancelled'));
    await rejected;
    expect(archive.destroyed).toBe(true);
    expect(container.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
  });

  it('reports a force-cleanup failure after a successful worker exit', async () => {
    const { worker, request, container } = setup();
    container.remove.mockRejectedValue(new Error('cleanup failed'));
    await expect(worker.run(request)).rejects.toThrow('cleanup failed');
    expect(request.consumeArchive).toHaveBeenCalled();
  });

  it('removes a verified worker when Docker loses the create response', async () => {
    const { worker, request, createContainer, getContainer, container } =
      setup();
    createContainer.mockRejectedValueOnce(new Error('connection reset'));

    await expect(worker.run(request)).rejects.toThrow('connection reset');
    expect(getContainer).toHaveBeenCalledWith('rebroid-gapps-worker-job-1');
    expect(container.inspect.mock.invocationCallOrder[0]).toBeLessThan(
      container.remove.mock.invocationCallOrder[0],
    );
    expect(container.remove).toHaveBeenCalledWith(
      expect.objectContaining({
        force: true,
        abortSignal: expect.any(AbortSignal),
      }),
    );
    expect(container.start).not.toHaveBeenCalled();
  });

  it('uses fresh Docker inventory and only releases the slot for stopped or absent workers', async () => {
    const { worker, listContainers, read } = setup();
    listContainers
      .mockResolvedValueOnce([{ State: 'removing' }])
      .mockRejectedValueOnce(new Error('Docker unavailable'))
      .mockResolvedValueOnce([{ State: 'exited' }])
      .mockResolvedValueOnce([]);

    await expect(worker.hasUnstoppedWorkers()).resolves.toBe(true);
    await expect(worker.hasUnstoppedWorkers()).rejects.toThrow(
      'Docker unavailable',
    );
    await expect(worker.hasUnstoppedWorkers()).resolves.toBe(false);
    await expect(worker.hasUnstoppedWorkers()).resolves.toBe(false);
    expect(listContainers).toHaveBeenCalledTimes(4);
    expect(read).toHaveBeenCalledWith(
      expect.any(Function),
      'Check managed GApps workers',
      {
        deadline: expect.objectContaining({ timeoutMs: 60_000 }),
      },
    );
    expect(listContainers).toHaveBeenCalledWith(
      expect.objectContaining({
        all: true,
        abortSignal: expect.any(AbortSignal),
        filters: {
          label: [
            'com.rebroid.managed=true',
            'com.rebroid.component=gapps-patch-worker',
          ],
        },
      }),
    );
  });
});
