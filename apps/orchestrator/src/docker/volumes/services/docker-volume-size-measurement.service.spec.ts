import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerHelperImageService } from './docker-helper-image.service';
import {
  DockerVolumeSizeMeasurementService,
  VolumeSizeHelperUnresponsiveError,
  helperRunTimeoutMs,
  helperStartTimeoutMs,
} from './docker-volume-size-measurement.service';

const notFound = Object.assign(new Error('no such container'), {
  statusCode: 404,
});

function fixture({ selfImage }: { selfImage: string | null }) {
  const config = new ConfigService({
    app: {
      docker: {
        socketPath: '/var/run/docker.sock',
        requestTimeoutMs: 15_000,
        slowRequestWarningMs: 5_000,
        maxConcurrentReads: 4,
        longOperationTimeoutMs: 30_000,
        maxConcurrentLongOperations: 4,
        resourcePrefix: 'rebroid',
      },
    },
  });
  const engine = new DockerEngineService(config);
  const dial = jest.spyOn(engine.streamDocker.modem, 'dial');
  jest.spyOn(engine.docker.modem, 'dial');

  const self = {
    inspect: jest.fn(() =>
      selfImage
        ? Promise.resolve({ Image: selfImage })
        : Promise.reject(notFound),
    ),
  };
  const leftover = { remove: jest.fn(() => Promise.resolve()) };
  const listContainers = jest
    .spyOn(engine.docker, 'listContainers')
    .mockResolvedValue([]);
  jest
    .spyOn(engine.docker, 'getContainer')
    .mockImplementation(
      (id) => (id === engine.orchestratorHostname ? self : leftover) as never,
    );
  const existingVolume = {
    inspect: jest.fn(() => Promise.resolve({ Name: 'volume' })),
  };
  jest
    .spyOn(engine.docker, 'getVolume')
    .mockReturnValue(existingVolume as never);

  const helper = {
    start: jest.fn<Promise<void>, [unknown?]>(() => Promise.resolve()),
    wait: jest.fn<
      Promise<{ StatusCode: number }>,
      [{ abortSignal?: AbortSignal }?]
    >(() => Promise.resolve({ StatusCode: 1 })),
    kill: jest.fn<Promise<void>, [unknown?]>(() => Promise.resolve()),
    logs: jest.fn(),
    remove: jest.fn(() => Promise.resolve()),
  };
  const createContainer = jest
    .spyOn(engine.streamDocker, 'createContainer')
    .mockResolvedValue(helper as never);
  const service = new DockerVolumeSizeMeasurementService(
    engine,
    new DockerHelperImageService(engine, config),
  );
  return {
    service,
    dial,
    createContainer,
    helper,
    engine,
    listContainers,
    leftover,
  };
}

describe('DockerVolumeSizeMeasurementService', () => {
  afterEach(() => jest.restoreAllMocks());

  it("measures a bounded batch with a read-only helper without network, secrets or the Docker socket, never Docker's disk usage report", async () => {
    const { service, createContainer, helper, dial } = fixture({
      selfImage: 'sha256:app',
    });
    const names = Array.from({ length: 10 }, (_, index) => `volume-${index}`);
    // du exits non-zero after an unreadable entry but still prints totals.
    helper.logs.mockResolvedValue(
      Buffer.from(
        [
          "du: can't open '/v/1/x': Permission denied",
          ...names.slice(0, 8).map((_, index) => `${index + 1}\t/v/${index}`),
          '',
        ].join('\r\n'),
      ),
    );

    const result = await service.measure(names);

    expect(result).toEqual({
      helperAvailable: true,
      results: new Map(
        names
          .slice(0, 8)
          .map((name, index) => [
            name,
            { status: 'measured', bytes: (index + 1) * 1024 },
          ]),
      ),
    });
    expect(dial).not.toHaveBeenCalled();
    expect(createContainer).toHaveBeenCalledTimes(1);
    const options = createContainer.mock
      .calls[0][0] as Dockerode.ContainerCreateOptions;
    expect(options).toMatchObject({
      Image: 'sha256:app',
      Entrypoint: ['du'],
      Cmd: ['-sk', ...names.slice(0, 8).map((_, index) => `/v/${index}`)],
      Env: [],
      NetworkDisabled: true,
      HostConfig: {
        NetworkMode: 'none',
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        CapAdd: ['DAC_READ_SEARCH'],
        SecurityOpt: ['no-new-privileges:true'],
      },
    });
    expect(options.HostConfig?.Binds ?? []).toEqual([]);
    expect(options.HostConfig?.Mounts).toEqual(
      names.slice(0, 8).map((Source, index) => ({
        Type: 'volume',
        Source,
        Target: `/v/${index}`,
        ReadOnly: true,
        VolumeOptions: { NoCopy: true },
      })),
    );
    expect(helper.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
  });

  it('does not hold the Docker queue or the volume locks while du runs', async () => {
    const { service, helper, engine } = fixture({
      selfImage: 'sha256:app',
    });
    let exit!: () => void;
    helper.wait.mockImplementation(
      () =>
        new Promise((resolve) => {
          exit = () => resolve({ StatusCode: 0 });
        }),
    );
    helper.logs.mockResolvedValue(Buffer.from('4\t/v/0\r\n'));
    const measuring = service.measure(['volume']);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(helper.start).toHaveBeenCalled();

    await expect(
      engine.mutate(() => Promise.resolve('started'), 'Start device', {
        resources: [dockerResource.volume('volume')],
      }),
    ).resolves.toBe('started');
    await expect(
      engine.mutate(() => Promise.resolve('pruned'), 'Prune volumes'),
    ).resolves.toBe('pruned');

    exit();
    await expect(measuring).resolves.toEqual({
      helperAvailable: true,
      results: new Map([['volume', { status: 'measured', bytes: 4096 }]]),
    });
  });

  it('removes a failed helper and reports its volumes as failed with the reason', async () => {
    const { service, helper } = fixture({ selfImage: 'sha256:app' });
    helper.wait.mockRejectedValue(new Error('wait failed'));

    await expect(service.measure(['sized', 'opaque'])).resolves.toEqual({
      helperAvailable: true,
      results: new Map([
        [
          'sized',
          { status: 'failed', reason: 'The size helper failed: wait failed' },
        ],
        [
          'opaque',
          { status: 'failed', reason: 'The size helper failed: wait failed' },
        ],
      ]),
    });
    expect(helper.remove).toHaveBeenCalled();
  });

  it('measures the other volumes when Docker cannot mount one of them', async () => {
    const { service, helper, createContainer } = fixture({
      selfImage: 'sha256:app',
    });
    const mountError = Object.assign(
      new Error(
        "(HTTP code 500) server error - error while mounting volume '/var/lib/docker/volumes/immich_app-data/_data': failed to mount local volume: mount /home/me/immich/app-data:/var/lib/docker/volumes/immich_app-data/_data, flags: 0x1000: no such file or directory",
      ),
      { statusCode: 500 },
    );
    const mounted = (call: number) =>
      (
        createContainer.mock.calls[call][0] as Dockerode.ContainerCreateOptions
      ).HostConfig?.Mounts?.map(({ Source }) => Source);
    helper.start.mockImplementation(() => {
      const sources = mounted(createContainer.mock.calls.length - 1) ?? [];
      return sources.includes('immich_app-data')
        ? Promise.reject(mountError)
        : Promise.resolve();
    });
    helper.logs.mockResolvedValue(Buffer.from('4\t/v/0\r\n'));

    const result = await service.measure(['photos', 'immich_app-data', 'db']);

    expect(result).toEqual({
      helperAvailable: true,
      results: new Map([
        ['photos', { status: 'measured', bytes: 4096 }],
        [
          'immich_app-data',
          {
            status: 'failed',
            reason: expect.stringMatching(
              /^Docker could not mount this volume: error while mounting volume .*no such file or directory$/,
            ),
          },
        ],
        ['db', { status: 'measured', bytes: 4096 }],
      ]),
    });
    expect(mounted(0)).toEqual(['photos', 'immich_app-data', 'db']);
    expect(createContainer).toHaveBeenCalledTimes(4);
    // Every helper Docker created is removed, including the ones that failed to start.
    expect(helper.remove).toHaveBeenCalledTimes(4);
  });

  it('keeps the sizes du finished when a run takes too long, and fails only the volume it was reading', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { service, helper } = fixture({ selfImage: 'sha256:app' });
      helper.wait.mockImplementation(
        (options) =>
          new Promise((_, reject) =>
            options?.abortSignal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            ),
          ),
      );
      helper.logs.mockResolvedValue(Buffer.from('8\t/v/0\r\n'));

      const measuring = service.measure(['small', 'huge', 'later']);
      await jest.advanceTimersByTimeAsync(helperRunTimeoutMs);

      await expect(measuring).resolves.toEqual({
        helperAvailable: true,
        results: new Map([
          ['small', { status: 'measured', bytes: 8192 }],
          [
            'huge',
            {
              status: 'failed',
              reason: expect.stringContaining(
                'Measuring took longer than 10 minutes',
              ),
            },
          ],
        ]),
      });
      expect(helper.kill).toHaveBeenCalled();
      expect(helper.remove).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops and removes the helper when the measurement is cancelled', async () => {
    const { service, helper } = fixture({ selfImage: 'sha256:app' });
    let waiting!: () => void;
    const started = new Promise<void>((resolve) => (waiting = resolve));
    helper.wait.mockImplementation(
      (options) =>
        new Promise((_, reject) => {
          waiting();
          options?.abortSignal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    const controller = new AbortController();
    const reason = new Error('stopped');

    const measuring = service.measure(['data', 'more'], controller.signal);
    await started;
    controller.abort(reason);

    await expect(measuring).rejects.toBe(reason);
    expect(helper.remove).toHaveBeenCalled();
    expect(helper.logs).not.toHaveBeenCalled();
  });

  it('removes a helper the daemon may have created when creating it was aborted', async () => {
    const { service, engine, createContainer, listContainers } = fixture({
      selfImage: 'sha256:app',
    });
    let creating!: () => void;
    const created = new Promise<void>((resolve) => (creating = resolve));
    createContainer.mockImplementationOnce(
      (options: Dockerode.ContainerCreateOptions) =>
        new Promise((_, reject) => {
          creating();
          (
            options as { abortSignal?: AbortSignal }
          ).abortSignal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    const createdHelper = {
      // The daemon had not finished creating it, or never did.
      remove: jest.fn(() => Promise.reject(notFound)),
    };
    const getContainer = jest
      .spyOn(engine.streamDocker, 'getContainer')
      .mockReturnValue(createdHelper as never);
    const controller = new AbortController();
    const reason = new Error('stopped');

    const measuring = service.measure(['data'], controller.signal);
    await created;
    controller.abort(reason);

    // The cleanup neither masks the cancellation nor fails on a missing helper.
    await expect(measuring).rejects.toBe(reason);
    const name = (
      createContainer.mock.calls[0][0] as Dockerode.ContainerCreateOptions
    ).name;
    expect(name).toMatch(/^rebroid-volume-size-worker-/);
    expect(getContainer).toHaveBeenCalledWith(name);
    expect(createdHelper.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true, v: false }),
    );

    // The next run looks for leftovers again, in case the daemon created it later.
    await service.measure(['data']);
    expect(listContainers).toHaveBeenCalledTimes(2);
  });

  it('gives up when Docker does not start the helper in time, without holding the volumes', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { service, engine } = fixture({ selfImage: 'sha256:app' });
      // A host-wide change that never finishes holds the whole Docker queue.
      void engine.mutate(() => new Promise(() => undefined), 'Stuck change');

      const measuring = service.measure(['data']);
      const outcome = measuring.catch((error: unknown) => error);
      await jest.advanceTimersByTimeAsync(helperStartTimeoutMs);

      await expect(outcome).resolves.toBeInstanceOf(
        VolumeSizeHelperUnresponsiveError,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports volumes removed before the helper started as missing', async () => {
    const { service, engine, createContainer } = fixture({
      selfImage: 'sha256:app',
    });
    jest.spyOn(engine.docker, 'getVolume').mockReturnValue({
      inspect: jest.fn(() => Promise.reject(notFound)),
    } as never);

    await expect(service.measure(['gone'])).resolves.toEqual({
      helperAvailable: true,
      results: new Map([['gone', { status: 'missing' }]]),
    });
    expect(createContainer).not.toHaveBeenCalled();
  });

  it('removes helpers an interrupted run left behind before mounting volumes again', async () => {
    const { service, listContainers, leftover, createContainer } = fixture({
      selfImage: 'sha256:app',
    });
    listContainers.mockResolvedValue([{ Id: 'old-helper' }] as never);

    await service.measure(['data']);

    expect(listContainers).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {
          label: [
            'com.rebroid.managed=true',
            'com.rebroid.component=volume-size-worker',
            'com.rebroid.resource-prefix=rebroid',
          ],
        },
      }),
    );
    expect(leftover.remove).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
    expect(leftover.remove.mock.invocationCallOrder[0]).toBeLessThan(
      createContainer.mock.invocationCallOrder[0],
    );
  });

  it('reports that no helper image is available without starting anything', async () => {
    const { service, createContainer } = fixture({ selfImage: null });

    await expect(service.measure(['data'])).resolves.toEqual({
      helperAvailable: false,
    });
    expect(createContainer).not.toHaveBeenCalled();
  });
});
