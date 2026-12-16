import { AndroidAppsRuntimeConfigurationService } from './android-apps-runtime-configuration.service';

describe('AndroidAppsRuntimeConfigurationService.removeIfConfigurationChanged', () => {
  const device = (path: string, permissions = 'rwm') => ({
    PathOnHost: path,
    PathInContainer: path,
    CgroupPermissions: permissions,
  });
  const configuration = {
    containerArgs: ['androidboot.redroid_gpu_mode=guest'],
    devices: [],
    optionalDevices: ['/dev/ashmem:/dev/ashmem:rwm'],
    rendering: { mode: 'software' as const, renderDevice: null },
  };
  const setup = (
    containerProfile: string,
    inspect: { labels?: Record<string, string>; hostConfig: object },
  ) => {
    const lifecycle = {
      inspectContainer: jest.fn().mockResolvedValue({
        Config: {
          Cmd: ['androidboot.redroid_gpu_mode=guest'],
          Labels: inspect.labels ?? {},
        },
        HostConfig: { CgroupnsMode: 'private', ...inspect.hostConfig },
        State: { Running: false },
      }),
      removeContainer: jest.fn(),
    };
    const networkPolicy = { remove: jest.fn() };
    const service = new AndroidAppsRuntimeConfigurationService(
      { containerProfile, cgroupnsMode: 'private' } as never,
      {} as never,
      lifecycle as never,
      networkPolicy as never,
    );
    const changed = () =>
      service.removeIfConfigurationChanged(
        { id: 'app', containerId: 'container' } as never,
        configuration,
      );
    return { changed, lifecycle };
  };

  it('keeps a container created before profiles were recorded under the privileged profile', async () => {
    const { changed, lifecycle } = setup('privileged', {
      hostConfig: { Privileged: true, Devices: [device('/dev/ashmem')] },
    });
    await expect(changed()).resolves.toBe(false);
    expect(lifecycle.removeContainer).not.toHaveBeenCalled();
  });

  it('replaces a stopped privileged container once devices run restricted', async () => {
    const { changed, lifecycle } = setup('restricted', {
      hostConfig: { Privileged: true, Devices: [device('/dev/ashmem')] },
    });
    await expect(changed()).resolves.toBe(true);
    expect(lifecycle.removeContainer).toHaveBeenCalledWith('container', {
      applicationId: 'app',
      force: false,
      removeVolumes: false,
    });
  });

  it('keeps a restricted container whose engine expanded the profile devices', async () => {
    const { changed, lifecycle } = setup('restricted', {
      labels: { 'com.rebroid.container-profile': 'restricted' },
      hostConfig: {
        Privileged: false,
        Devices: [
          device('/dev/ashmem'),
          device('/dev/dma_heap/system', ''),
          device('/dev/dma_heap/reserved', ''),
          device('/dev/uinput', ''),
          device('/dev/fuse', ''),
        ],
      },
    });
    await expect(changed()).resolves.toBe(false);
    expect(lifecycle.removeContainer).not.toHaveBeenCalled();
  });

  it('replaces a stopped restricted container once devices run privileged again', async () => {
    const { changed } = setup('privileged', {
      labels: { 'com.rebroid.container-profile': 'restricted' },
      hostConfig: { Privileged: false, Devices: [device('/dev/ashmem')] },
    });
    await expect(changed()).resolves.toBe(true);
  });

  it('still replaces a container with an unexpected device outside the profile', async () => {
    const { changed } = setup('restricted', {
      labels: { 'com.rebroid.container-profile': 'restricted' },
      hostConfig: {
        Privileged: false,
        Devices: [device('/dev/ashmem'), device('/dev/kvm')],
      },
    });
    await expect(changed()).resolves.toBe(true);
  });
});
