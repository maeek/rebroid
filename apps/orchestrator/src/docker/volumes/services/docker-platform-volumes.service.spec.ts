import { describe, it, expect, vi } from 'vitest';
import { fakeEnginePorts, fakeId } from '@rebroid/engine-adapter/testing';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerPlatformVolumesService } from './docker-platform-volumes.service';

const dockerError = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

function fixture({
  measuring = false,
  remove = () => Promise.resolve(),
}: {
  measuring?: boolean;
  remove?: () => Promise<void>;
} = {}) {
  const steps: string[] = [];
  const volume = {
    remove: vi.fn(async () => {
      steps.push('remove');
      await remove();
    }),
  };
  const released = vi.fn(() => {
    steps.push('released');
    return Promise.resolve();
  });
  const engine = {
    resourcePrefix: 'rebroid',
    docker: { getVolume: vi.fn(() => volume) },
    volumeHolds: { released },
    mutate: vi.fn(async (operation: () => Promise<unknown>) => {
      steps.push('lock');
      try {
        return await operation();
      } finally {
        steps.push('unlock');
      }
    }),
    isDockerNotFound: (error: { statusCode?: number }) =>
      error.statusCode === 404,
    isDockerConflict: (error: { statusCode?: number }) =>
      error.statusCode === 409,
    errorMessage: (error: Error) => error.message,
  };
  const sizes = {
    isMeasuring: vi.fn(() => {
      steps.push('isMeasuring');
      return measuring;
    }),
    forgetVolume: vi.fn(() => {
      steps.push('forget');
      return Promise.resolve();
    }),
  };
  const service = new DockerPlatformVolumesService(
    engine as never,
    {} as never,
    sizes as never,
  );
  return { service, engine, volume, released, sizes, steps };
}

describe('DockerPlatformVolumesService.removePlatformVolume', () => {
  it('checks for a measurement under the volume lock, waits for helpers, removes it, then forgets its size', async () => {
    const { service, sizes, engine, steps } = fixture();

    await expect(service.removePlatformVolume('data')).resolves.toEqual({
      id: 'data',
      removed: true,
    });
    expect(steps).toEqual([
      'lock',
      'isMeasuring',
      'released',
      'remove',
      'forget',
      'unlock',
    ]);
    expect(sizes.isMeasuring).toHaveBeenCalledWith('data');
    expect(sizes.forgetVolume).toHaveBeenCalledWith('data');
    expect(engine.mutate).toHaveBeenCalledWith(
      expect.any(Function),
      'Remove volume data',
      { resources: [expect.anything()] },
    );
  });

  it('refuses while the volume is queued or being measured, without touching Docker or its size', async () => {
    const { service, volume, released, sizes, steps } = fixture({
      measuring: true,
    });

    await expect(service.removePlatformVolume('data')).rejects.toEqual(
      new RequestRejectedError(
        'conflict',
        'This volume is being measured. Stop the measurement on the Volumes page or wait for it, then remove the volume.',
      ),
    );
    expect(steps).toEqual(['lock', 'isMeasuring', 'unlock']);
    expect(released).not.toHaveBeenCalled();
    expect(volume.remove).not.toHaveBeenCalled();
    expect(sizes.forgetVolume).not.toHaveBeenCalled();
  });

  it('explains a volume still in use and keeps its size', async () => {
    const { service, sizes } = fixture({
      remove: () =>
        Promise.reject(dockerError(409, 'remove data: volume is in use')),
    });

    await expect(service.removePlatformVolume('data')).rejects.toEqual(
      new RequestRejectedError(
        'conflict',
        'A container still uses this volume. Remove the containers that mount it first.',
      ),
    );
    expect(sizes.forgetVolume).not.toHaveBeenCalled();
  });

  it('reports a volume that is already gone and forgets its size', async () => {
    const { service, sizes } = fixture({
      remove: () => Promise.reject(dockerError(404, 'no such volume')),
    });

    await expect(service.removePlatformVolume('data')).rejects.toMatchObject({
      rejection: 'not_found',
    });
    expect(sizes.forgetVolume).toHaveBeenCalledWith('data');
  });

  it('reports the removal when only forgetting the size fails', async () => {
    const { service, sizes } = fixture();
    sizes.forgetVolume.mockRejectedValueOnce(new Error('database locked'));

    await expect(service.removePlatformVolume('data')).resolves.toEqual({
      id: 'data',
      removed: true,
    });
  });
});

describe('DockerPlatformVolumesService.belongsToOtherInstallation', () => {
  const { service } = fixture();

  it.each([
    ['this prefix', true, { 'com.rebroid.resource-prefix': 'rebroid' }, false],
    [
      'another prefix',
      true,
      { 'com.rebroid.resource-prefix': 'rebroid-test' },
      true,
    ],
    ['no prefix', true, {}, true],
    ['an unmanaged volume', false, {}, false],
  ])('answers for %s', (_case, managed, labels, expected) => {
    expect(service.belongsToOtherInstallation({ managed, labels })).toBe(
      expected,
    );
  });
});

describe('DockerPlatformVolumesService.getPlatformVolumeDetails', () => {
  const details = (name: string) => {
    const { ports } = fakeEnginePorts();
    const sizes = { getCachedVolumeSizes: async () => [null] };
    return new DockerPlatformVolumesService(
      {} as never,
      ports,
      sizes as never,
    ).getPlatformVolumeDetails(name);
  };

  it('joins a volume with its size and the containers that mount it', async () => {
    await expect(details('data')).resolves.toMatchObject({
      volume: { name: 'data', orphaned: false, size: null },
      inspect: { Name: 'data' },
      relatedContainers: [{ id: fakeId('db') }],
    });
  });

  it('answers not found for a missing volume', async () => {
    await expect(details('gone')).rejects.toMatchObject({
      rejection: 'not_found',
    });
  });
});
