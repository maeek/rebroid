import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerPlatformVolumesService } from './docker-platform-volumes.service';

const dockerError = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

function fixture({
  forget = true,
  remove = () => Promise.resolve(),
}: {
  forget?: boolean;
  remove?: () => Promise<void>;
} = {}) {
  const volume = { remove: jest.fn(remove) };
  const released = jest.fn(() => Promise.resolve());
  const engine = {
    docker: { getVolume: jest.fn(() => volume) },
    volumeHolds: { released },
    mutate: jest.fn((operation: () => Promise<unknown>) => operation()),
    isDockerNotFound: (error: { statusCode?: number }) =>
      error.statusCode === 404,
    isDockerConflict: (error: { statusCode?: number }) =>
      error.statusCode === 409,
    errorMessage: (error: Error) => error.message,
  };
  const sizes = { forgetVolume: jest.fn(() => Promise.resolve(forget)) };
  const service = new DockerPlatformVolumesService(
    engine as never,
    {} as never,
    sizes as never,
  );
  return { service, engine, volume, released, sizes };
}

describe('DockerPlatformVolumesService.removePlatformVolume', () => {
  it('waits for helpers using the volume, removes it and forgets its size', async () => {
    const { service, volume, released, sizes, engine } = fixture();

    await expect(service.removePlatformVolume('data')).resolves.toEqual({
      id: 'data',
      removed: true,
    });
    expect(sizes.forgetVolume).toHaveBeenCalledWith('data');
    expect(released).toHaveBeenCalledWith('data');
    expect(volume.remove).toHaveBeenCalledWith();
    expect(engine.mutate).toHaveBeenCalledWith(
      expect.any(Function),
      'Remove volume data',
      { resources: [expect.anything()] },
    );
  });

  it('refuses while the volume is being measured, without touching Docker', async () => {
    const { service, volume } = fixture({ forget: false });

    await expect(service.removePlatformVolume('data')).rejects.toThrow(
      'This volume is being measured.',
    );
    expect(volume.remove).not.toHaveBeenCalled();
  });

  it('explains a volume still in use', async () => {
    const { service } = fixture({
      remove: () =>
        Promise.reject(dockerError(409, 'remove data: volume is in use')),
    });

    await expect(service.removePlatformVolume('data')).rejects.toEqual(
      new RequestRejectedError(
        'conflict',
        'A container still uses this volume. Remove the containers that mount it first.',
      ),
    );
  });

  it('reports a volume that is already gone', async () => {
    const { service } = fixture({
      remove: () => Promise.reject(dockerError(404, 'no such volume')),
    });

    await expect(service.removePlatformVolume('data')).rejects.toMatchObject({
      rejection: 'not_found',
    });
  });
});
