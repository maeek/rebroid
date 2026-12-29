import {
  EngineError,
  LOCAL_ENGINE_HOST,
} from '@rebroid/engine-adapter/contracts';
import {
  engineRejection,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import type { DockerPlatformImagesPort } from '../../docker/contracts/docker-platform-images.port';
import { ImageRegistryService } from './image-registry.service';
import type { NamedImage, RegistryQuestion } from './image-update-state';

const local = LOCAL_ENGINE_HOST;
const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const image: NamedImage = {
  id: 'sha256:old',
  repoTags: ['web:1'],
  repoDigests: ['web@sha256:d1'],
};
const about = (...references: string[]): RegistryQuestion[] =>
  references.map((reference) => ({ reference, image, isNamed: true }));

const setup = () => {
  const readDigest = jest.fn<Promise<string>, [string, AbortSignal]>(() =>
    Promise.resolve('sha256:d2'),
  );
  const inspect = jest.fn(() =>
    Promise.resolve({
      inspect: { Id: 'sha256:new', RepoDigests: ['web@sha256:d9'] },
    }),
  );
  const service = new ImageRegistryService(
    {
      readRegistryDigest: readDigest,
      getPlatformImageDetails: inspect,
    } as unknown as DockerPlatformImagesPort,
    {
      remote: () => ({
        ports: {
          images: {
            inspect,
            registryDigest: (
              _host: string,
              reference: string,
              signal: AbortSignal,
            ) => readDigest(reference, signal),
          },
        },
      }),
    } as unknown as DockerHostsPort,
  );
  const asked = () => readDigest.mock.calls.map(([reference]) => reference);
  return { service, readDigest, inspect, asked };
};

const allWell = { failed: 0, notReached: 0 };

describe(ImageRegistryService.name, () => {
  afterEach(() => jest.useRealTimers());

  it('asks about each name once, and keeps the answers of hosts apart', async () => {
    const { service, asked } = setup();
    await expect(
      service.ask(local, [
        about('web:1', 'docker.io/library/web:1'),
        about('web:1'),
      ]),
    ).resolves.toEqual({ checked: 1, ...allWell });
    expect(asked()).toEqual(['web:1']);
    expect(service.recordsOf(local)('web:1')?.answer?.digests).toEqual([
      'sha256:d2',
    ]);
    expect(service.recordsOf(remote)('web:1')).toBeUndefined();
  });

  it('uses an answer again for five minutes, but not a failure', async () => {
    jest.useFakeTimers();
    const { service, readDigest, asked } = setup();
    readDigest.mockImplementation((reference) =>
      reference === 'db:1'
        ? Promise.reject(new Error('The registry said no.'))
        : Promise.resolve('sha256:d2'),
    );
    const ask = () => service.ask(local, [about('web:1', 'db:1')]);
    await expect(ask()).resolves.toEqual({
      checked: 2,
      failed: 1,
      notReached: 0,
    });
    await ask();
    expect(asked()).toEqual(['web:1', 'db:1', 'db:1']);
    jest.advanceTimersByTime(5 * 60_000);
    await ask();
    expect(asked().slice(3)).toEqual(['web:1', 'db:1']);
  });

  it('asks again when another image has the name now', async () => {
    const { service, asked } = setup();
    await service.ask(local, [about('web:1')]);
    await service.ask(local, [
      [
        {
          reference: 'web:1',
          image: { ...image, id: 'sha256:other' },
          isNamed: true,
        },
      ],
    ]);
    expect(asked()).toHaveLength(2);
  });

  it('keeps the last good answer when a read fails', async () => {
    jest.useFakeTimers();
    const { service, readDigest } = setup();
    await service.ask(local, [about('web:1')]);
    const { answer } = service.recordsOf(local)('web:1')!;
    jest.advanceTimersByTime(5 * 60_000);
    readDigest.mockRejectedValue(new Error('The registry said no.'));
    await service.ask(local, [about('web:1')]);
    expect(service.recordsOf(local)('web:1')).toEqual({
      answer,
      failedAt: Date.now(),
    });
  });

  it('shares its few reads and the names between two checks at once', async () => {
    const { service, readDigest, asked } = setup();
    let running = 0;
    let most = 0;
    readDigest.mockImplementation(async () => {
      most = Math.max(most, (running += 1));
      await new Promise((resolve) => setImmediate(resolve));
      running -= 1;
      return 'sha256:d2';
    });
    const names = Array.from({ length: 40 }, (_, index) => `web:${index}`);
    await expect(
      Promise.all([
        service.ask(local, [about(...names)]),
        service.ask(local, [about(...names)]),
      ]),
    ).resolves.toEqual([
      { checked: 40, ...allWell },
      { checked: 40, ...allWell },
    ]);
    expect(asked()).toHaveLength(40);
    expect(most).toBe(4);
  });

  it('reports the names it did not reach, and goes on with them the next time', async () => {
    const { service, readDigest, asked } = setup();
    const outOfTime = new AbortController();
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(outOfTime.signal);
    readDigest.mockImplementation((reference, signal) => {
      if (reference === 'web:0') return Promise.resolve('sha256:d2');
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      });
    });
    const names = Array.from({ length: 9 }, (_, index) => `web:${index}`);
    const check = service.ask(local, [about(...names)]);
    await new Promise((resolve) => setImmediate(resolve));
    outOfTime.abort();
    await expect(check).resolves.toEqual({
      checked: 1,
      failed: 0,
      notReached: 8,
    });
    expect(service.recordsOf(local)('web:5')).toBeUndefined();
    timeout.mockRestore();

    readDigest.mockReset();
    readDigest.mockResolvedValue('sha256:d2');
    await service.ask(local, [about('web:0', 'web:8'), about('web:7')]);
    expect(asked()).toEqual(['web:8', 'web:7']);
  });

  it('gives up at the first answer of an agent that is too old', async () => {
    const { service, readDigest } = setup();
    readDigest.mockRejectedValue(new EngineError('unsupported'));
    const names = Array.from({ length: 40 }, (_, index) => `web:${index}`);
    await expect(service.ask(remote, [about(...names)])).rejects.toMatchObject({
      message: engineRejection(new EngineError('unsupported')).message,
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(readDigest.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it.each([local, remote])(
    'takes what a pull on %s brought for the answer',
    async (hostId) => {
      const { service, inspect, asked } = setup();
      await service.notePull(hostId, 'docker.io/library/web:1');
      expect(inspect).toHaveBeenCalledTimes(1);
      expect(service.recordsOf(hostId)('web:1')).toMatchObject({
        answer: { digests: ['sha256:d9'], imageId: 'new' },
        failedAt: null,
      });
      expect(asked()).toEqual([]);
    },
  );

  it('does not fail with a pull it cannot look up, and notes none by digest', async () => {
    const { service, inspect } = setup();
    inspect.mockRejectedValue(new Error('gone'));
    await expect(service.notePull(local, 'web:1')).resolves.toBeUndefined();
    expect(service.recordsOf(local)('web:1')).toBeUndefined();
    inspect.mockClear();
    await service.notePull(local, 'web@sha256:d1');
    expect(inspect).not.toHaveBeenCalled();
  });
});
