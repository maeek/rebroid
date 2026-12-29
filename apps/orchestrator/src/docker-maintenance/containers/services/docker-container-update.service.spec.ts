import type {
  ContainerUpdate,
  DockerListedContainer,
} from '@rebroid/core/contracts/docker';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  resourceLabels,
  type EngineContainerUpdate,
} from '@rebroid/engine-adapter/contracts';
import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import {
  engineRejection,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { DockerPlatformImagesPort } from '../../../docker/contracts/docker-platform-images.port';
import type { HostDiskPort } from '../../../host-disk/contracts/host-disk.port';
import type { InstanceAdmissionPort } from '../../../instance-admission/contracts/instance-admission.port';
import { ImageRegistryService } from '../../registry/image-registry.service';
import type { NamedImage } from '../../registry/image-update-state';
import { DockerContainerUpdateService } from './docker-container-update.service';

const local = LOCAL_ENGINE_HOST;
const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';

interface Row {
  id: string;
  image: string;
  imageId: string;
  kind: string | null;
  ownService: boolean;
  labels: Record<string, string>;
}

/** An image that was pulled under a name. */
const pulled = (id: string, digest: string, ...repoTags: string[]) => ({
  id,
  repoTags,
  repoDigests: ['web', 'db'].map((name) => `${name}@sha256:${digest}`),
});

const deviceLabels = {
  [resourceLabels.managed]: 'true',
  [resourceLabels.reference]: 'device',
};

const row = (id: string, image: string, changes: Partial<Row> = {}): Row => ({
  id,
  image,
  imageId: `image of ${id}`,
  kind: null,
  ownService: false,
  labels: {},
  ...changes,
});

const setup = (
  rows: Row[],
  registry: Record<string, string> = {},
  others: NamedImage[] = [],
) => {
  const digestFor = jest.fn((reference: string) =>
    registry[reference]
      ? Promise.resolve(registry[reference])
      : Promise.reject(new Error('The registry said no.')),
  );
  const images = [
    ...rows
      .filter(({ image }) => !image.startsWith('built'))
      .map(({ imageId }) => pulled(imageId, 'old')),
    ...others,
  ];
  const update: EngineContainerUpdate = {
    id: 'job',
    containerId: 'new',
    name: 'web',
    image: 'web:1',
    phase: 'updated',
    message: null,
  };
  const inspectImage = jest.fn(() =>
    Promise.resolve({
      inspect: { Id: 'image of new', RepoDigests: ['web@sha256:old'] },
    }),
  );
  const inspect = jest.fn(() =>
    Promise.resolve({ inspect: { Config: { Image: 'web' } } }),
  );
  const containers = {
    listPlatformContainers: jest.fn(() => Promise.resolve(rows)),
    getPlatformContainerDetails: inspect,
    startPlatformContainerUpdate: jest.fn(() => Promise.resolve({ id: 'job' })),
    getPlatformContainerUpdate: jest.fn(() => Promise.resolve(update)),
  };
  const ports = {
    containers: {
      startUpdate: jest.fn(() => Promise.resolve({ id: 'far' })),
      updateProgress: jest.fn(() => Promise.resolve(update)),
      inspect,
    },
    images: {
      inspect: inspectImage,
      registryDigest: jest.fn((_host: string, reference: string) =>
        digestFor(reference),
      ),
    },
  };
  const admission = {
    admit: jest.fn((_work: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
    track: jest.fn(),
  };
  const disk = { assertRoom: jest.fn(() => Promise.resolve()) };
  const listImages = jest.fn(() => Promise.resolve(images));
  const imagesPort = {
    listPlatformImages: listImages,
    readRegistryDigest: digestFor,
    getPlatformImageDetails: inspectImage,
  } as unknown as DockerPlatformImagesPort;
  const hosts = {
    remote: () => ({
      ports,
      inventory: { listContainers: () => Promise.resolve(rows), listImages },
    }),
  } as unknown as DockerHostsPort;
  const service = new DockerContainerUpdateService(
    containers as unknown as DockerPlatformContainersPort,
    imagesPort,
    {
      markOwnServices: (all: unknown) => Promise.resolve(all),
    } as unknown as DockerContainerAccessPort,
    hosts,
    admission as unknown as InstanceAdmissionPort,
    disk as unknown as HostDiskPort,
    new ImageRegistryService(imagesPort, hosts),
  );
  const list = (hostId: string = local, listed: Partial<Row>[] = rows) =>
    service.withUpdates(hostId, listed as unknown as DockerListedContainer[]);
  const stateOf = async (id: string, hostId: string = local) =>
    (await list(hostId)).find((one) => one.id === id)?.update;
  return {
    service,
    digestFor,
    containers,
    ports,
    admission,
    disk,
    inspect,
    listImages,
    update,
    list,
    stateOf,
  };
};

describe(DockerContainerUpdateService.name, () => {
  it.each([local, remote])(
    'finds the containers with a newer image on %s',
    async (hostId) => {
      const { service, digestFor, list, stateOf } = setup(
        [row('a', 'web'), row('b', 'web:latest'), row('c', 'db:17')],
        { 'web:latest': 'sha256:new', 'db:17': 'sha256:old' },
      );
      await expect(stateOf('a', hostId)).resolves.toBeNull();
      await expect(service.check(hostId)).resolves.toEqual({
        checked: 2,
        available: 2,
        failed: 0,
        notReached: 0,
      });
      expect(digestFor).toHaveBeenCalledTimes(2);
      const listed = await list(hostId);
      expect(listed.map(({ update }) => update)).toEqual([
        'available',
        'available',
        'current',
      ]);
    },
  );

  it('asks nothing about what cannot be updated', async () => {
    const { service, digestFor } = setup([
      row('device', 'redroid:14', { kind: 'android', labels: deviceLabels }),
      row('own', 'rebroid:1', { ownService: true }),
      row('built', 'built-here:1'),
      row('pinned', 'web@sha256:0f'),
    ]);
    await expect(service.check(local)).resolves.toEqual({
      checked: 0,
      available: 0,
      failed: 0,
      notReached: 0,
    });
    expect(digestFor).not.toHaveBeenCalled();
  });

  it('looks up the name of an image that has lost it', async () => {
    const { service, inspect, stateOf } = setup(
      [row('a', `sha256:${'0f'.repeat(32)}`)],
      { 'web:latest': 'sha256:new' },
    );
    await service.check(local);
    await expect(stateOf('a')).resolves.toBe('available');
    // The name of a container never changes.
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it.each([local, remote])(
    'knows without a registry that a newer image has the name on %s',
    async (hostId) => {
      const { service, digestFor, stateOf } = setup(
        [row('a', `sha256:${'0f'.repeat(32)}`)],
        {},
        [pulled('newer', 'new', 'web:latest')],
      );
      await expect(stateOf('a', hostId)).resolves.toBe('available');
      await expect(service.check(hostId)).resolves.toEqual({
        checked: 0,
        available: 1,
        failed: 0,
        notReached: 0,
      });
      expect(digestFor).not.toHaveBeenCalled();
    },
  );

  it.each([local, remote])(
    'tells what each chosen container on %s could be updated to',
    async (hostId) => {
      const exact = `web@sha256:${'0'.repeat(64)}`;
      const { service, digestFor } = setup(
        [
          row('behind', 'web'),
          row('current', 'db:17'),
          row('silent', 'web:3'),
          row('exact', exact),
          row('built', 'built:1'),
          row('device', 'web', { kind: 'android', labels: deviceLabels }),
          row('other', 'db:16'),
        ],
        { 'web:latest': 'sha256:new', 'db:17': 'sha256:old' },
      );
      const chosen = [
        'behind',
        'current',
        'silent',
        'exact',
        'built',
        'device',
      ];
      const newest = await service.newestImages(hostId, chosen);
      expect(Object.fromEntries(newest)).toEqual({
        behind: { state: 'newer', digests: ['sha256:new'] },
        current: { state: 'current' },
        silent: { state: 'unanswered' },
        exact: { state: 'no-updates', reason: expect.any(String) as string },
        built: { state: 'no-updates', reason: expect.any(String) as string },
        device: { state: 'no-updates', reason: expect.any(String) as string },
      });
      expect(digestFor).toHaveBeenCalledTimes(3);
    },
  );

  it('asks the registry also when the host has a newer image already', async () => {
    const { service } = setup(
      [row('a', `sha256:${'0f'.repeat(32)}`)],
      { 'web:latest': 'sha256:newest' },
      [pulled('image of the name', 'new', 'web:latest')],
    );
    await expect(service.newestImages(local, ['a'])).resolves.toEqual(
      new Map([['a', { state: 'newer', digests: ['sha256:newest'] }]]),
    );
  });

  it('says nothing about devices and services of Rebroid', async () => {
    const { listImages, list } = setup([
      row('device', 'redroid:14', { labels: deviceLabels }),
      row('own', 'rebroid:1', { ownService: true }),
    ]);
    const listed = await list();
    expect(listed.map(({ update }) => update)).toEqual([null, null]);
    expect(listed.map((one) => one.updateReference)).toEqual([null, null]);
    expect(listImages).not.toHaveBeenCalled();
  });

  it('lists the containers also when their images or names cannot be read', async () => {
    const { listImages, inspect, stateOf } = setup(
      [row('a', `sha256:${'0f'.repeat(32)}`)],
      {},
      [pulled('newer', 'new', 'web:latest')],
    );
    listImages.mockRejectedValueOnce(new Error('No answer.'));
    await expect(stateOf('a')).resolves.toBeNull();
    inspect.mockRejectedValueOnce(new Error('No answer.'));
    await expect(stateOf('a')).resolves.toBeNull();
    await expect(stateOf('a')).resolves.toBe('available');
  });

  it('counts what no registry answered for, and says so', async () => {
    const { service, stateOf } = setup([row('a', 'web'), row('b', 'db')], {
      'db:latest': 'sha256:old',
    });
    await expect(service.check(local)).resolves.toMatchObject({
      checked: 2,
      failed: 1,
    });
    await expect(stateOf('a')).resolves.toBe('failed');
    await expect(stateOf('b')).resolves.toBe('current');
  });

  it('fails when the agent of a host is older than updates', async () => {
    const { service, digestFor } = setup([row('a', 'web')]);
    digestFor.mockRejectedValue(new EngineError('unsupported'));
    await expect(service.check(remote)).rejects.toMatchObject({
      message: engineRejection(new EngineError('unsupported')).message,
    });
  });

  it('joins a running check of the same host', async () => {
    const { service, digestFor } = setup([row('a', 'web')], {
      'web:latest': 'sha256:new',
    });
    await Promise.all([service.check(local), service.check(local)]);
    expect(digestFor).toHaveBeenCalledTimes(1);
  });

  it('starts an update that a restore waits for', async () => {
    const { service, containers, admission, disk } = setup([]);
    await expect(service.start(local, 'a')).resolves.toEqual({ id: 'job' });
    expect(disk.assertRoom).toHaveBeenCalled();
    expect(containers.startPlatformContainerUpdate).toHaveBeenCalledWith('a');
    expect(admission.track).toHaveBeenCalledWith(
      'upload',
      'container update job',
      expect.any(Promise),
    );
  });

  it('pulls nothing on a full disk', async () => {
    const { service, containers, disk } = setup([]);
    disk.assertRoom.mockRejectedValue(new Error('full'));
    await expect(service.start(local, 'a')).rejects.toThrow('full');
    expect(containers.startPlatformContainerUpdate).not.toHaveBeenCalled();
  });

  it('starts one on another host through its agent', async () => {
    const { service, ports, admission } = setup([]);
    await expect(service.start(remote, 'a')).resolves.toEqual({ id: 'far' });
    expect(ports.containers.startUpdate).toHaveBeenCalledWith({
      hostId: remote,
      id: 'a',
    });
    expect(admission.admit).not.toHaveBeenCalled();
  });

  it('takes the end of an update for what the registry has', async () => {
    const fresh = row('new', 'web:1', { imageId: 'image of new' });
    const { service, digestFor, stateOf } = setup([fresh]);
    // Nobody says that this job pulled anything.
    await service.progress(local, 'job');
    await expect(stateOf('new')).resolves.toBeNull();

    await service.start(local, 'a');
    await service.progress(local, 'job');
    await expect(stateOf('new')).resolves.toBe('current');
    expect(digestFor).not.toHaveBeenCalled();
  });

  it('learns nothing about the registry from an edit', async () => {
    const edited = row('new', 'web:1', { imageId: 'image of new' });
    const { service, admission, stateOf } = setup([edited], {
      'web:1': 'sha256:new',
    });
    await service.check(local);
    service.trackUntilEnded('job');
    expect(admission.track).toHaveBeenCalledTimes(1);
    await expect(service.progress(local, 'job')).resolves.toMatchObject({
      phase: 'updated',
      containerId: 'new',
    });
    // The new container still waits for the newer image of its name.
    await expect(stateOf('new')).resolves.toBe('available');
  });

  it('learns nothing from an update that failed', async () => {
    const fresh = row('new', 'web:1', { imageId: 'image of new' });
    const { service, update, stateOf } = setup([fresh]);
    update.phase = 'failed' satisfies ContainerUpdate['phase'];
    await service.start(local, 'a');
    await service.progress(local, 'job');
    await expect(stateOf('new')).resolves.toBeNull();
  });

  it('looks a container up again after it was gone', async () => {
    const { inspect, list } = setup([row('a', `sha256:${'0f'.repeat(32)}`)]);
    await list();
    await list(local, []);
    await list();
    expect(inspect).toHaveBeenCalledTimes(2);
  });
});
