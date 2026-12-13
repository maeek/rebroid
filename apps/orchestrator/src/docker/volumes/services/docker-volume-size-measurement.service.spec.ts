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
      sizes: new Map(
        names.slice(0, 8).map((name, index) => [name, (index + 1) * 1024]),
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
      sizes: new Map([['volume', 4096]]),
    });
  });

  it('removes a failed helper and reports no sizes for its volumes', async () => {
    const { service, helper } = fixture({ selfImage: 'sha256:app' });
    helper.wait.mockRejectedValue(new Error('wait failed'));

    await expect(service.measure(['sized', 'opaque'])).resolves.toEqual({
      helperAvailable: true,
      sizes: new Map(),
    });
    expect(helper.remove).toHaveBeenCalled();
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

  it('lists the volumes each container mounts read-write and whether it runs', async () => {
    const { service, listContainers } = fixture({ selfImage: 'sha256:app' });
    listContainers.mockResolvedValue([
      {
        Id: 'device',
        State: 'running',
        Mounts: [
          { Type: 'volume', Name: 'data', RW: true },
          { Type: 'bind', Source: '/host', RW: true },
          { Type: 'volume', Name: 'shared', RW: false },
        ],
      },
      {
        Id: 'helper',
        State: 'running',
        Mounts: [{ Type: 'volume', Name: 'data', RW: false }],
      },
      {
        Id: 'stopped',
        State: 'exited',
        Mounts: [{ Type: 'volume', Name: 'old', RW: true }],
      },
    ] as never);

    await expect(service.listVolumeWriters()).resolves.toEqual([
      { id: 'device', running: true, volumes: ['data'] },
      { id: 'stopped', running: false, volumes: ['old'] },
    ]);
  });
});
