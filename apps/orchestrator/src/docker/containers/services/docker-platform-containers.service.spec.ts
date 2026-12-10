import { PayloadTooLargeException } from '@nestjs/common';
import { DockerPlatformContainersService } from './docker-platform-containers.service';

const entries = [{ stream: 'stdout', timestamp: null, text: 'output' }];
const bytes = 2 * 1024 * 1024;

it('caps log reads by line count and bytes and rejects invalid tail values', async () => {
  const getBoundedContainerLogEntries = jest.fn().mockResolvedValue(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    { getBoundedContainerLogEntries } as never,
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
  await expect(
    docker.getPlatformContainerLogs('container', NaN),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    docker.getPlatformContainerLogs('container', 100, 0),
  ).rejects.toMatchObject({ status: 400 });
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
    .mockRejectedValueOnce(new PayloadTooLargeException())
    .mockResolvedValueOnce(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    { getBoundedContainerLogEntries } as never,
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
