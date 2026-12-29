import type { DockerListedContainer } from '@rebroid/core/contracts/docker';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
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
import { DockerContainerUpdateService } from './docker-container-update.service';

const local = LOCAL_ENGINE_HOST;
const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';

interface Row {
  id: string;
  image: string;
  imageId: string;
  kind: string | null;
  ownService: boolean;
}

const row = (id: string, image: string, changes: Partial<Row> = {}): Row => ({
  id,
  image,
  imageId: `image of ${id}`,
  kind: null,
  ownService: false,
  ...changes,
});

const setup = (rows: Row[], registry: Record<string, string> = {}) => {
  const digestFor = jest.fn((reference: string) =>
    registry[reference]
      ? Promise.resolve(registry[reference])
      : Promise.reject(new Error('The registry said no.')),
  );
  const images = rows
    .filter(({ image }) => !image.startsWith('built'))
    .map(({ imageId }) => ({ id: imageId, repoDigests: ['app@sha256:old'] }));
  const update: EngineContainerUpdate = {
    id: 'job',
    containerId: 'new',
    name: 'web',
    image: 'web:1',
    phase: 'updated',
    message: null,
  };
  const containers = {
    listPlatformContainers: jest.fn(() => Promise.resolve(rows)),
    getPlatformContainerDetails: jest.fn(() =>
      Promise.resolve({ inspect: { Config: { Image: 'web' } } }),
    ),
    startPlatformContainerUpdate: jest.fn(() => Promise.resolve({ id: 'job' })),
    getPlatformContainerUpdate: jest.fn(() => Promise.resolve(update)),
  };
  const ports = {
    containers: {
      startUpdate: jest.fn(() => Promise.resolve({ id: 'far' })),
      updateProgress: jest.fn(() => Promise.resolve(update)),
      inspect: jest.fn(),
    },
    images: {
      list: () => Promise.resolve(images),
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
  const service = new DockerContainerUpdateService(
    containers as unknown as DockerPlatformContainersPort,
    {
      listPlatformImages: () => Promise.resolve(images),
      readRegistryDigest: digestFor,
    } as unknown as DockerPlatformImagesPort,
    {
      markOwnServices: (all: unknown) => Promise.resolve(all),
    } as unknown as DockerContainerAccessPort,
    {
      remote: () => ({
        ports,
        inventory: { listContainers: () => Promise.resolve(rows) },
      }),
    } as unknown as DockerHostsPort,
    admission as unknown as InstanceAdmissionPort,
    disk as unknown as HostDiskPort,
  );
  const stateOf = (id: string, hostId: string = local) =>
    service
      .withUpdates(hostId, [
        ...rows,
        { id: 'new' },
      ] as unknown as DockerListedContainer[])
      .find((one) => one.id === id)?.update;
  return { service, digestFor, containers, ports, admission, disk, stateOf };
};

describe(DockerContainerUpdateService.name, () => {
  it.each([local, remote])(
    'finds the containers with a newer image on %s',
    async (hostId) => {
      const { service, digestFor, stateOf } = setup(
        [row('a', 'web'), row('b', 'web:latest'), row('c', 'db:17')],
        { 'web:latest': 'sha256:new', 'db:17': 'sha256:old' },
      );
      expect(stateOf('a', hostId)).toBeNull();
      await expect(service.check(hostId)).resolves.toEqual({
        checked: 2,
        available: 2,
        failed: 0,
      });
      expect(digestFor).toHaveBeenCalledTimes(2);
      expect(['a', 'b', 'c'].map((id) => stateOf(id, hostId))).toEqual([
        'available',
        'available',
        'current',
      ]);
    },
  );

  it('asks nothing about what cannot be updated', async () => {
    const { service, digestFor } = setup([
      row('device', 'redroid:14', { kind: 'android' }),
      row('own', 'rebroid:1', { ownService: true }),
      row('built', 'built-here:1'),
      row('pinned', 'web@sha256:0f'),
    ]);
    await expect(service.check(local)).resolves.toEqual({
      checked: 0,
      available: 0,
      failed: 0,
    });
    expect(digestFor).not.toHaveBeenCalled();
  });

  it('looks up the name of an image that has lost it', async () => {
    const { service, stateOf } = setup(
      [row('a', `sha256:${'0f'.repeat(32)}`)],
      { 'web:latest': 'sha256:new' },
    );
    await service.check(local);
    expect(stateOf('a')).toBe('available');
  });

  it('counts what no registry answered for, and says nothing about it', async () => {
    const { service, stateOf } = setup([row('a', 'web'), row('b', 'db')], {
      'db:latest': 'sha256:old',
    });
    await expect(service.check(local)).resolves.toMatchObject({
      checked: 2,
      failed: 1,
    });
    expect([stateOf('a'), stateOf('b')]).toEqual([null, 'current']);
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

  it('knows that the new container is current', async () => {
    const { service, stateOf } = setup([]);
    await service.progress(local, 'job');
    expect(stateOf('new')).toBe('current');
  });

  it('forgets a container that is gone', async () => {
    const { service, stateOf } = setup([row('a', 'web')], {
      'web:latest': 'sha256:new',
    });
    await service.check(local);
    service.withUpdates(local, []);
    expect(stateOf('a')).toBeNull();
  });
});
