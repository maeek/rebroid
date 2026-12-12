import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerPlatformContainersService } from './docker-platform-containers.service';

const entries = [{ stream: 'stdout', timestamp: null, text: 'output' }];
const bytes = 2 * 1024 * 1024;

it('caps log reads by line count and bytes', async () => {
  const getBoundedContainerLogEntries = jest.fn().mockResolvedValue(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    {} as never,
  );

  await expect(
    docker.getPlatformContainerLogs('container', 2000),
  ).resolves.toMatchObject({ entries, source: 'container' });
  expect(getBoundedContainerLogEntries).toHaveBeenCalledWith('container', {
    tail: 1000,
    maxBytes: bytes,
  });
  expect(getBoundedContainerLogEntries).toHaveBeenCalledTimes(1);
});

it('limits a log read to a recent window on the host clock', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-10T13:00:00Z') });
  const getBoundedContainerLogEntries = jest.fn().mockResolvedValue(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  await docker.getPlatformContainerLogs('container', 100, 3600);
  jest.useRealTimers();
  expect(getBoundedContainerLogEntries).toHaveBeenCalledWith('container', {
    tail: 100,
    maxBytes: bytes,
    since: Date.parse('2026-12-10T12:00:00Z') / 1000,
  });
});

it('reads a shorter tail when the requested tail exceeds the byte limit', async () => {
  const getBoundedContainerLogEntries = jest
    .fn()
    .mockRejectedValueOnce(
      new RequestRejectedError(
        'too_large',
        'The container log tail exceeds the read limit.',
      ),
    )
    .mockResolvedValueOnce(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    {} as never,
  );

  await expect(
    docker.getPlatformContainerLogs('container'),
  ).resolves.toMatchObject({ entries });
  expect(getBoundedContainerLogEntries.mock.calls).toEqual([
    ['container', { tail: 500, maxBytes: bytes }],
    ['container', { tail: 20, maxBytes: bytes }],
  ]);
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

it.each(['stop', 'remove'] as const)(
  'drains workflow operations before platform %s and uses the inspected container ID',
  async (action) => {
    const stopContainer = jest.fn();
    const removeContainer = jest.fn();
    const docker = new DockerPlatformContainersService(
      { orchestratorHostname: 'orchestrator' } as never,
      {
        stopContainer,
        removeContainer,
        inspectContainer: async () => ({
          Id: 'full-container-id',
          Config: {
            Labels: {
              'com.rebroid.managed': 'true',
              'com.rebroid.application-id': 'app',
            },
          },
        }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const entered = deferred();
    const release = deferred();
    const admit = jest.fn(async (_target, operation: () => Promise<void>) => {
      entered.resolve();
      await release.promise;
      await operation();
    });
    const mutation =
      action === 'stop'
        ? docker.stopPlatformContainer('alias', admit)
        : docker.removePlatformContainer('alias', true, admit);
    try {
      await entered.promise;
      expect(admit).toHaveBeenCalledWith(
        { id: 'full-container-id', applicationId: 'app' },
        expect.any(Function),
      );
      expect(stopContainer).not.toHaveBeenCalled();
      expect(removeContainer).not.toHaveBeenCalled();
    } finally {
      release.resolve();
      await mutation;
    }
    if (action === 'stop') {
      expect(stopContainer).toHaveBeenCalledWith('full-container-id');
    } else {
      expect(removeContainer).toHaveBeenCalledWith('full-container-id', {
        force: true,
      });
    }
  },
);

describe('startPlatformContainer', () => {
  const createService = (labels: Record<string, string>) => {
    const startContainer = jest.fn();
    const docker = new DockerPlatformContainersService(
      { orchestratorHostname: 'orchestrator' } as never,
      {
        startContainer,
        inspectContainer: async () => ({
          Id: 'full-container-id',
          Config: { Labels: labels },
        }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { docker, startContainer };
  };

  it('starts a platform container by its inspected ID', async () => {
    const { docker, startContainer } = createService({});

    await expect(docker.startPlatformContainer('alias')).resolves.toEqual({
      id: 'alias',
      started: true,
    });
    expect(startContainer).toHaveBeenCalledWith('full-container-id');
  });

  it('refuses device containers, which start through their device', async () => {
    const { docker, startContainer } = createService({
      'com.rebroid.managed': 'true',
      'com.rebroid.application-id': 'app',
    });

    await expect(docker.startPlatformContainer('alias')).rejects.toMatchObject({
      rejection: 'conflict',
      message: expect.stringContaining(
        'Start device containers from their device',
      ),
    });
    expect(startContainer).not.toHaveBeenCalled();
  });
});
