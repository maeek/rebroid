import { describe, it, expect, vi, type Mock } from 'vitest';
import { DockerContainerProvisioningService } from './docker-container-provisioning.service';

describe('fixed device addresses', () => {
  const spec = {
    applicationId: 'app',
    containerName: 'app-container',
    networkName: 'app-network',
    volumeName: 'saved-profile',
    dataMountPath: '/data',
    image: 'redroid/redroid:16.0.0-latest',
    adbPort: 5555,
    securityProfile: 'privileged' as const,
    persistentData: false,
  };
  const provisioner = (
    createContainer: Mock,
    existing?: { Id: string },
    inspect?: unknown,
    labels: Mock = vi.fn(() => ({})),
  ) =>
    new DockerContainerProvisioningService(
      {
        docker: {
          createContainer,
          getContainer: vi.fn((id: string) => ({ id })),
        },
        mutate: (operation: () => Promise<unknown>) => operation(),
        labels,
        errorMessage: (error: Error) => error.message,
        isResourceAlreadyExists: () => false,
      } as never,
      { ensureImage: vi.fn() } as never,
      {
        findContainerByName: vi.fn().mockResolvedValue(existing),
        inspectContainer: vi.fn().mockResolvedValue(inspect),
      } as never,
    );

  it('keeps a dynamic address and IPv6 settings when none are requested', async () => {
    const createContainer = vi.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer(spec);
    const [options] = createContainer.mock.calls[0] as [
      { HostConfig: { Sysctls?: unknown }; NetworkingConfig: unknown },
    ];
    expect(options.NetworkingConfig).toEqual({
      EndpointsConfig: { 'app-network': {} },
    });
    expect(options.HostConfig.Sysctls).toBeUndefined();
  });

  it('refuses to reuse a runtime whose fixed address differs', async () => {
    const createContainer = vi.fn();
    const inspect = (address: string) => ({
      Config: { Cmd: [] },
      HostConfig: { Privileged: true },
      NetworkSettings: {
        Networks: {
          'app-network': { IPAMConfig: { IPv4Address: address } },
        },
      },
    });
    await expect(
      provisioner(
        createContainer,
        { Id: 'existing' },
        inspect('172.18.0.9'),
      ).createApplicationContainer({
        ...spec,
        networkIpv4: '172.18.0.2',
        requireMatchingConfiguration: true,
      }),
    ).rejects.toThrow('different configuration');
    await expect(
      provisioner(
        createContainer,
        { Id: 'existing' },
        inspect('172.18.0.2'),
      ).createApplicationContainer({
        ...spec,
        networkIpv4: '172.18.0.2',
        requireMatchingConfiguration: true,
      }),
    ).resolves.toEqual({ id: 'existing' });
    expect(createContainer).not.toHaveBeenCalled();
  });
});

describe('container profiles', () => {
  const spec = {
    applicationId: 'app',
    containerName: 'app-container',
    networkName: 'app-network',
    volumeName: 'saved-profile',
    dataMountPath: '/data',
    image: 'redroid/redroid:14.0.0-latest',
    adbPort: 5555,
    persistentData: false,
    securityOptions: ['label=disable'],
    optionalDevices: ['/dev/ashmem:/dev/ashmem:rwm'],
  };
  type Submitted = { HostConfig: import('dockerode').HostConfig };
  const provisioner = (
    createContainer: Mock,
    existing?: { Id: string },
    inspect?: unknown,
    hostLoopDevices: string[] | null = null,
  ) => {
    const service = new DockerContainerProvisioningService(
      {
        docker: {
          createContainer,
          getContainer: vi.fn((id: string) => ({ id })),
        },
        mutate: (operation: () => Promise<unknown>) => operation(),
        labels: () => ({}),
        errorMessage: (error: Error) => error.message,
        isResourceAlreadyExists: () => false,
      } as never,
      { ensureImage: vi.fn() } as never,
      {
        findContainerByName: vi.fn().mockResolvedValue(existing),
        inspectContainer: vi.fn().mockResolvedValue(inspect),
      } as never,
    );
    vi.spyOn(service, 'hostLoopDevices').mockResolvedValue(hostLoopDevices);
    return service;
  };
  const mapping = (path: string) => ({
    PathOnHost: path,
    PathInContainer: path,
    CgroupPermissions: 'rwm',
  });
  const submitted = (createContainer: Mock, call = 0) =>
    (createContainer.mock.calls[call] as [Submitted])[0].HostConfig;

  it('keeps the profile when a device was already mapped as required', async () => {
    const createContainer = vi.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer({
      ...spec,
      devices: ['/dev/fuse:/dev/fuse:rw'],
      securityProfile: 'restricted',
    });
    expect(submitted(createContainer).Devices).toEqual([
      { ...mapping('/dev/fuse'), CgroupPermissions: 'rw' },
      mapping('/dev/ashmem'),
      mapping('/dev/dma_heap'),
      mapping('/dev/uinput'),
      mapping('/dev/loop-control'),
    ]);
  });

  it('maps the loop devices the host has, and leaves out only the one that went away', async () => {
    const createContainer = vi
      .fn()
      .mockRejectedValueOnce(new Error('stat /dev/loop10: no such file'))
      .mockResolvedValue({ id: 'created' });
    await provisioner(createContainer, undefined, undefined, [
      '/dev/loop1',
      '/dev/loop10',
    ]).createApplicationContainer({ ...spec, securityProfile: 'restricted' });
    expect(createContainer).toHaveBeenCalledTimes(2);
    const retried = submitted(createContainer, 1).Devices;
    expect(retried).toContainEqual(mapping('/dev/loop1'));
    expect(retried).not.toContainEqual(mapping('/dev/loop10'));
  });

  it('runs a device without added privileges for the legacy unprivileged setting', async () => {
    const createContainer = vi.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer({
      ...spec,
      securityOptions: [],
      securityProfile: 'unprivileged',
    });
    const hostConfig = submitted(createContainer);
    expect(hostConfig.Privileged).toBe(false);
    expect(hostConfig.CapAdd).toBeUndefined();
    expect(hostConfig.SecurityOpt).toBeUndefined();
    expect(hostConfig.Devices).toEqual([mapping('/dev/ashmem')]);
  });

  const restrictedOnPodman = {
    Config: {
      Cmd: [],
      Labels: { 'com.rebroid.container-profile': 'restricted' },
    },
    // Podman reports capabilities against its defaults and expands /dev/dma_heap.
    HostConfig: {
      Privileged: false,
      CapDrop: ['SETFCAP', 'SYS_CHROOT'],
      Devices: [
        { ...mapping('/dev/dma_heap/system'), CgroupPermissions: '' },
        { ...mapping('/dev/fuse'), CgroupPermissions: '' },
      ],
    },
  };

  it.each([
    [
      'privileged',
      { Config: { Cmd: [] }, HostConfig: { Privileged: true } },
      'restricted',
    ],
    ['restricted', restrictedOnPodman, 'privileged'],
    [
      'unprivileged',
      { Config: { Cmd: [] }, HostConfig: { Privileged: false } },
      'restricted',
    ],
  ] as const)(
    'refuses to reuse a %s runtime under another profile until it is recreated',
    async (existingProfile, inspect, otherProfile) => {
      const createContainer = vi.fn();
      const request = (securityProfile: typeof existingProfile) =>
        provisioner(
          createContainer,
          { Id: 'existing' },
          inspect,
        ).createApplicationContainer({
          ...spec,
          optionalDevices: [],
          securityProfile,
          requireMatchingConfiguration: true,
        });
      await expect(request(existingProfile)).resolves.toEqual({
        id: 'existing',
      });
      await expect(request(otherProfile)).rejects.toThrow(
        'different configuration',
      );
      expect(createContainer).not.toHaveBeenCalled();
    },
  );
});

it('refuses a hardened device when the engine runs on another kernel', async () => {
  const createContainer = vi.fn();
  const provisioner = new DockerContainerProvisioningService(
    {
      docker: { createContainer },
      info: vi.fn().mockResolvedValue({ KernelVersion: 'another-kernel' }),
      mutate: (operation: () => Promise<unknown>) => operation(),
      labels: () => ({}),
      errorMessage: (error: Error) => error.message,
      isResourceAlreadyExists: () => false,
    } as never,
    { ensureImage: vi.fn() } as never,
    { findContainerByName: vi.fn() } as never,
  );

  await expect(
    provisioner.createApplicationContainer({
      applicationId: 'app',
      containerName: 'app-container',
      networkName: 'app-network',
      volumeName: 'saved-profile',
      dataMountPath: '/data',
      image: 'redroid/redroid:16.0.0-latest',
      adbPort: 5555,
      securityProfile: 'hardened',
      persistentData: true,
    }),
  ).rejects.toThrow('binder device number');
  expect(createContainer).not.toHaveBeenCalled();
});
