import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import type { DockerHostsPort } from '../../../docker/contracts/docker-hosts.port';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { DockerPlatformImagesPort } from '../../../docker/contracts/docker-platform-images.port';
import { ImageRegistryService } from '../../registry/image-registry.service';
import type { NamedImage } from '../../registry/image-update-state';
import { DockerImageUpdateService } from './docker-image-update.service';

const local = LOCAL_ENGINE_HOST;
const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';

const image = (name: string, digest = 'old'): NamedImage => ({
  id: `sha256:${name}`,
  repoTags: [`${name}:1`],
  repoDigests: [`${name}@sha256:${digest}`],
});

const setup = (
  images: NamedImage[],
  usedIds: string[] = [],
  hostList: unknown[] = [],
) => {
  const containers = usedIds.map((imageId) => ({ imageId }));
  const readDigest = jest.fn((reference: string) =>
    reference.startsWith('private')
      ? Promise.reject(new Error('The registry said no.'))
      : Promise.resolve('sha256:new'),
  );
  const imagesPort = {
    listPlatformImages: () => Promise.resolve(images),
    readRegistryDigest: readDigest,
  } as unknown as DockerPlatformImagesPort;
  const hosts = {
    list: () => Promise.resolve(hostList),
    remote: () => ({
      ports: {
        images: {
          registryDigest: (_host: string, reference: string) =>
            readDigest(reference),
        },
      },
      inventory: {
        listImages: () => Promise.resolve(images),
        listContainers: () => Promise.resolve(containers),
      },
    }),
  } as unknown as DockerHostsPort;
  const service = new DockerImageUpdateService(
    imagesPort,
    {
      listPlatformContainers: () => Promise.resolve(containers),
    } as unknown as DockerPlatformContainersPort,
    hosts,
    new ImageRegistryService(imagesPort, hosts),
  );
  const asked = () => readDigest.mock.calls.map(([reference]) => reference);
  return { service, asked };
};

describe(DockerImageUpdateService.name, () => {
  it.each([local, remote])(
    'finds the images with a newer version on %s',
    async (hostId) => {
      const images = [
        image('web'),
        image('db', 'new'),
        image('private'),
        { ...image('built'), repoDigests: [] },
        { ...image('nameless'), repoTags: [] },
      ];
      const { service, asked } = setup(images);
      await expect(service.check(hostId)).resolves.toEqual({
        checked: 3,
        available: 1,
        failed: 1,
        notReached: 0,
      });
      expect(asked()).toEqual(['web:1', 'db:1', 'private:1']);
      expect(
        service.withUpdates(hostId, images).map(({ update }) => update),
      ).toEqual(['available', 'current', 'failed', 'local', null]);
    },
  );

  it('asks about the images in use first', async () => {
    const { service, asked } = setup(
      [image('unused'), image('web'), image('spare'), image('db')],
      ['sha256:web', 'sha256:db'],
    );
    await service.check(local);
    expect(asked()).toEqual(['web:1', 'db:1', 'unused:1', 'spare:1']);
  });

  it('joins a running check of the same host', async () => {
    const { service, asked } = setup([image('web')]);
    const [one, other] = await Promise.all([
      service.check(local),
      service.check(local),
    ]);
    expect(one).toBe(other);
    expect(asked()).toHaveLength(1);
  });

  it('checks every connected host by itself and names one that fails', async () => {
    const host = (id: string, name: string, state = 'connected') => ({
      id,
      name,
      state,
    });
    const { service } = setup(
      [],
      [],
      [
        host(local, 'This host'),
        host('away', 'attic', 'unreachable'),
        host(remote, 'cellar'),
      ],
    );
    const nothing = { checked: 0, available: 0, failed: 0, notReached: 0 };
    const check = jest
      .spyOn(service, 'check')
      .mockRejectedValueOnce(new Error('gone'))
      .mockResolvedValueOnce({ ...nothing, notReached: 5 })
      .mockResolvedValueOnce({ ...nothing, notReached: 2 })
      .mockResolvedValueOnce({ ...nothing, notReached: 2 });

    await expect(service.checkEverywhere()).rejects.toThrow(
      'Could not check the images of: This host.',
    );
    // It goes on while a check reaches more, and gives up when it does not.
    expect(check.mock.calls).toEqual([[local], [remote], [remote], [remote]]);
  });
});
