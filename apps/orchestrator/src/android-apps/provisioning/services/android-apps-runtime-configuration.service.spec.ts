import { describe, it, expect, vi } from 'vitest';
import { AndroidAppsRuntimeConfigurationService } from './android-apps-runtime-configuration.service';

describe('AndroidAppsRuntimeConfigurationService.removeIfConfigurationChanged', () => {
  const device = (path: string, permissions = 'rwm') => ({
    PathOnHost: path,
    PathInContainer: path,
    CgroupPermissions: permissions,
  });
  const setup = (
    containerProfile: 'privileged' | 'restricted' | 'hardened',
    inspect: { labels?: Record<string, string>; hostConfig: object },
    {
      hostLoopDevices = null,
      profileMode = 'persistent',
    }: { hostLoopDevices?: string[] | null; profileMode?: string } = {},
  ) => {
    const lifecycle = {
      inspectContainer: vi.fn().mockResolvedValue({
        Config: {
          Cmd: ['androidboot.redroid_gpu_mode=guest'],
          Labels: inspect.labels ?? {},
        },
        HostConfig: { CgroupnsMode: 'private', ...inspect.hostConfig },
        State: { Running: false },
      }),
      removeContainer: vi.fn(),
    };
    const networkPolicy = { remove: vi.fn() };
    const service = new AndroidAppsRuntimeConfigurationService(
      { containerProfile, cgroupnsMode: 'private' } as never,
      {} as never,
      lifecycle as never,
      networkPolicy as never,
      { hostLoopDevices: async () => hostLoopDevices } as never,
    );
    const changed = () =>
      service.removeIfConfigurationChanged(
        { id: 'app', containerId: 'container', profileMode } as never,
        {
          containerArgs: ['androidboot.redroid_gpu_mode=guest'],
          devices: [],
          optionalDevices: ['/dev/ashmem:/dev/ashmem:rwm'],
          rendering: { mode: 'software', renderDevice: null },
          security: { profile: containerProfile, cgroupnsMode: 'private' },
        },
      );
    return { changed, lifecycle };
  };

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

  it.each([
    ['persistent', ['/dev/loop0'], false],
    ['persistent', ['/dev/loop0', '/dev/loop1'], true],
    ['temporary', ['/dev/loop0', '/dev/loop1'], false],
    ['temporary', [], true],
  ])(
    'with a %s profile and host loop devices %j, replaces the container: %s',
    async (profileMode, hostLoopDevices, replaced) => {
      const { changed } = setup(
        'restricted',
        {
          labels: { 'com.rebroid.container-profile': 'restricted' },
          hostConfig: { Privileged: false, Devices: [device('/dev/loop0')] },
        },
        { hostLoopDevices, profileMode },
      );
      await expect(changed()).resolves.toBe(replaced);
    },
  );

  it('replaces a stopped restricted container once devices run hardened', async () => {
    const { changed } = setup('hardened', {
      labels: { 'com.rebroid.container-profile': 'restricted' },
      hostConfig: { Privileged: false, Devices: [device('/dev/ashmem')] },
    });
    await expect(changed()).resolves.toBe(true);
  });
});

describe('AndroidAppsRuntimeConfigurationService.resolveSecurity', () => {
  const resolve = (containerProfile: string) =>
    new AndroidAppsRuntimeConfigurationService(
      { containerProfile } as never,
      {
        readAndroidContainerSecurity: vi
          .fn()
          .mockResolvedValue({ profile: 'hardened', cgroupnsMode: 'host' }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
    ).resolveSecurity();

  it('keeps the legacy unprivileged deployment setting', async () => {
    await expect(resolve('unprivileged')).resolves.toEqual({
      profile: 'unprivileged',
      cgroupnsMode: 'host',
    });
  });
});
