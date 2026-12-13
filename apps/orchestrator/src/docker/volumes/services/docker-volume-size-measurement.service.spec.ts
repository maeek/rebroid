import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerHelperImageService } from './docker-helper-image.service';
import { DockerVolumeSizeMeasurementService } from './docker-volume-size-measurement.service';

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
  const respondToDf = (body: unknown) =>
    dial.mockImplementation(((
      _options: unknown,
      callback: (error: unknown, data: unknown) => void,
    ) => callback(null, body)) as never);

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
    start: jest.fn(() => Promise.resolve()),
    wait: jest.fn(() => Promise.resolve({ StatusCode: 1 })),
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
    respondToDf,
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

  it("uses Docker's own volume sizes when the engine reports them", async () => {
    const { service, respondToDf, dial, createContainer } = fixture({
      selfImage: 'sha256:app',
    });
    respondToDf({
      Volumes: [
        { Name: 'one', UsageData: { Size: 4_096, RefCount: 1 } },
        { Name: 'two', UsageData: { Size: 0, RefCount: 0 } },
        { Name: 'other', UsageData: { Size: 9, RefCount: 0 } },
      ],
    });

    await expect(service.measure(['one', 'two'])).resolves.toEqual(
      new Map([
        ['one', 4_096],
        ['two', 0],
      ]),
    );
    expect(dial).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/system/df?',
        method: 'GET',
        options: { type: ['volume'] },
      }),
      expect.any(Function),
    );
    expect(createContainer).not.toHaveBeenCalled();
  });

  it('falls back to a bounded read-only helper without network, secrets or the Docker socket', async () => {
    const { service, respondToDf, createContainer, helper } = fixture({
      selfImage: 'sha256:app',
    });
    const names = Array.from({ length: 10 }, (_, index) => `volume-${index}`);
    respondToDf({
      Volumes: [
        ...names.map((Name) => ({
          Name,
          UsageData: { Size: -1, RefCount: 0 },
        })),
      ],
    });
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

    const sizes = await service.measure(names);

    expect(sizes).toEqual(
      new Map(
        names.slice(0, 8).map((name, index) => [name, (index + 1) * 1024]),
      ),
    );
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
    const { service, respondToDf, helper, engine } = fixture({
      selfImage: 'sha256:app',
    });
    respondToDf({ Volumes: [{ Name: 'volume', UsageData: { Size: -1 } }] });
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
    await expect(measuring).resolves.toEqual(new Map([['volume', 4096]]));
  });

  it("removes a failed helper and keeps Docker's sizes", async () => {
    const { service, respondToDf, helper } = fixture({
      selfImage: 'sha256:app',
    });
    respondToDf({
      Volumes: [
        { Name: 'sized', UsageData: { Size: 7 } },
        { Name: 'opaque', UsageData: { Size: -1 } },
      ],
    });
    helper.wait.mockRejectedValue(new Error('wait failed'));

    await expect(service.measure(['sized', 'opaque'])).resolves.toEqual(
      new Map([['sized', 7]]),
    );
    expect(helper.remove).toHaveBeenCalled();
  });

  it("falls back to the helper when Docker's report fails", async () => {
    const { service, dial, helper } = fixture({ selfImage: 'sha256:app' });
    dial.mockImplementation(((
      _options: unknown,
      callback: (error: unknown) => void,
    ) => callback(new Error('server error'))) as never);
    helper.logs.mockResolvedValue(Buffer.from('4\t/v/0\r\n'));

    await expect(service.measure(['data'])).resolves.toEqual(
      new Map([['data', 4096]]),
    );
  });

  it('removes helpers an interrupted run left behind before mounting volumes again', async () => {
    const { service, respondToDf, listContainers, leftover, createContainer } =
      fixture({ selfImage: 'sha256:app' });
    respondToDf({ Volumes: [] });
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

  it("skips Docker's full report while the helper catches up on volumes it cannot size", async () => {
    const { service, respondToDf, dial, helper } = fixture({
      selfImage: 'sha256:app',
    });
    respondToDf({ Volumes: [{ Name: 'opaque', UsageData: { Size: -1 } }] });
    helper.logs.mockResolvedValue(Buffer.from('1\t/v/0\r\n'));

    await service.measure(['opaque']);
    await service.measure(['opaque']);

    expect(dial).toHaveBeenCalledTimes(1);
  });

  it('reports no sizes when Docker cannot size volumes and no helper image is available', async () => {
    const { service, respondToDf, createContainer } = fixture({
      selfImage: null,
    });
    respondToDf({ Volumes: [{ Name: 'data', UsageData: { Size: -1 } }] });

    await expect(service.measure(['data'])).resolves.toEqual(new Map());
    expect(createContainer).not.toHaveBeenCalled();
  });
});
