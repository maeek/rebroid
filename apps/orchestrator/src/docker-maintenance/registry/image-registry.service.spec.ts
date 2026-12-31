import { describe, it, expect, vi } from 'vitest';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { hostEnginesOver } from '../hosts/testing/host-engines';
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
  const readDigest = vi.fn<(...args: [string, AbortSignal]) => Promise<string>>(
    () => Promise.resolve('sha256:d2'),
  );
  const inspect = vi.fn(() =>
    Promise.resolve({
      inspect: { Id: 'sha256:new', RepoDigests: ['web@sha256:d9'] },
    }),
  );
  const service = new ImageRegistryService(
    hostEnginesOver({
      images: {
        readRegistryDigest: readDigest,
        getPlatformImageDetails: inspect,
      },
      hosts: {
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
      },
    }),
  );
  const asked = () => readDigest.mock.calls.map(([reference]) => reference);
  return { service, readDigest, inspect, asked };
};

const allWell = { failed: 0, notReached: 0 };

describe(ImageRegistryService.name, () => {
  it('keeps the last good answer when a read fails', async () => {
    vi.useFakeTimers();
    const { service, readDigest } = setup();
    await service.ask(local, [about('web:1')]);
    const { answer } = service.recordsOf(local)('web:1')!;
    vi.advanceTimersByTime(5 * 60_000);
    readDigest.mockRejectedValue(new Error('The registry said no.'));
    await service.ask(local, [about('web:1')]);
    expect(service.recordsOf(local)('web:1')).toEqual({
      answer,
      failedAt: Date.now(),
      problem: null,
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
});
