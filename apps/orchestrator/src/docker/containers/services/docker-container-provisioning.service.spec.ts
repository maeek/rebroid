import { DockerContainerProvisioningService } from './docker-container-provisioning.service';

it('retains a required GPU mapping when Docker rejects optional ashmem', async () => {
  const submittedDevices: unknown[] = [];
  const createContainer = jest.fn(
    async (input: { HostConfig: { Devices: unknown } }) => {
      submittedDevices.push(input.HostConfig.Devices);
      if (submittedDevices.length === 1)
        throw new Error('stat /dev/ashmem: no such file');
      throw new Error('stat /dev/dri/renderD128: no such file');
    },
  );
  const provisioner = new DockerContainerProvisioningService(
    {
      docker: { createContainer },
      mutate: (operation: () => Promise<unknown>) => operation(),
      labels: () => ({}),
      errorMessage: (error: Error) => error.message,
      isResourceAlreadyExists: () => false,
    } as never,
    { ensureImage: jest.fn() } as never,
    { findContainerByName: jest.fn() } as never,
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
      securityProfile: 'privileged',
      persistentData: true,
      devices: ['/dev/dri/renderD128:/dev/dri/renderD128:rwm'],
      optionalDevices: ['/dev/ashmem'],
    }),
  ).rejects.toThrow('/dev/dri/renderD128');

  const mapping = (path: string) => ({
    PathOnHost: path,
    PathInContainer: path,
    CgroupPermissions: 'rwm',
  });
  expect(submittedDevices).toEqual([
    [mapping('/dev/dri/renderD128'), mapping('/dev/ashmem')],
    [mapping('/dev/dri/renderD128')],
  ]);
});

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
    createContainer: jest.Mock,
    existing?: { Id: string },
    inspect?: unknown,
    labels: jest.Mock = jest.fn(() => ({})),
  ) =>
    new DockerContainerProvisioningService(
      {
        docker: {
          createContainer,
          getContainer: jest.fn((id: string) => ({ id })),
        },
        mutate: (operation: () => Promise<unknown>) => operation(),
        labels,
        errorMessage: (error: Error) => error.message,
        isResourceAlreadyExists: () => false,
      } as never,
      { ensureImage: jest.fn() } as never,
      {
        findContainerByName: jest.fn().mockResolvedValue(existing),
        inspectContainer: jest.fn().mockResolvedValue(inspect),
      } as never,
    );

  it('labels the container as the runtime of an Android device', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
    const labels = jest.fn(() => ({ 'com.rebroid.kind': 'android' }));
    await provisioner(
      createContainer,
      undefined,
      undefined,
      labels,
    ).createApplicationContainer(spec);
    expect(labels).toHaveBeenCalledWith(
      { kind: 'android', id: 'app' },
      'runtime',
    );
    expect(createContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        Labels: {
          'com.rebroid.kind': 'android',
          'com.rebroid.container-profile': 'privileged',
        },
      }),
    );
  });

  it('creates the device on its fixed IPv4 address with IPv6 off', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer({
      ...spec,
      networkIpv4: '172.18.0.2',
      disableIpv6: true,
    });
    const [options] = createContainer.mock.calls[0] as [
      {
        HostConfig: { Sysctls?: Record<string, string> };
        NetworkingConfig: unknown;
      },
    ];
    expect(options.NetworkingConfig).toEqual({
      EndpointsConfig: {
        'app-network': { IPAMConfig: { IPv4Address: '172.18.0.2' } },
      },
    });
    expect(options.HostConfig.Sysctls).toEqual({
      'net.ipv6.conf.all.disable_ipv6': '1',
      'net.ipv6.conf.default.disable_ipv6': '1',
    });
  });

  it('keeps a dynamic address and IPv6 settings when none are requested', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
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
    const createContainer = jest.fn();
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
    createContainer: jest.Mock,
    existing?: { Id: string },
    inspect?: unknown,
    hostLoopDevices: string[] | null = null,
  ) => {
    const service = new DockerContainerProvisioningService(
      {
        docker: {
          createContainer,
          getContainer: jest.fn((id: string) => ({ id })),
        },
        mutate: (operation: () => Promise<unknown>) => operation(),
        labels: () => ({}),
        errorMessage: (error: Error) => error.message,
        isResourceAlreadyExists: () => false,
      } as never,
      { ensureImage: jest.fn() } as never,
      {
        findContainerByName: jest.fn().mockResolvedValue(existing),
        inspectContainer: jest.fn().mockResolvedValue(inspect),
      } as never,
    );
    jest.spyOn(service, 'hostLoopDevices').mockResolvedValue(hostLoopDevices);
    return service;
  };
  const mapping = (path: string) => ({
    PathOnHost: path,
    PathInContainer: path,
    CgroupPermissions: 'rwm',
  });
  const submitted = (createContainer: jest.Mock, call = 0) =>
    (createContainer.mock.calls[call] as [Submitted])[0].HostConfig;

  it('runs a privileged device with --privileged and nothing else added', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer({
      ...spec,
      securityProfile: 'privileged',
    });
    const hostConfig = submitted(createContainer);
    expect(hostConfig.Privileged).toBe(true);
    expect(hostConfig.CapAdd).toBeUndefined();
    expect(hostConfig.CapDrop).toBeUndefined();
    expect(hostConfig.Binds).toBeUndefined();
    expect(hostConfig.DeviceCgroupRules).toBeUndefined();
    expect(hostConfig.SecurityOpt).toEqual(['label=disable']);
    expect(hostConfig.Devices).toEqual([mapping('/dev/ashmem')]);
  });

  it('runs a restricted device with only the capabilities and devices ReDroid needs', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
    await provisioner(createContainer).createApplicationContainer({
      ...spec,
      securityProfile: 'restricted',
    });
    const hostConfig = submitted(createContainer);
    expect(hostConfig.Privileged).toBe(false);
    expect(hostConfig.CapDrop).toEqual(['ALL']);
    expect(hostConfig.CapAdd).toEqual([
      'SYS_ADMIN',
      'NET_ADMIN',
      'NET_RAW',
      'NET_BIND_SERVICE',
      'SYS_PTRACE',
      'SYS_NICE',
      'SYS_RESOURCE',
      'IPC_LOCK',
      'KILL',
      'CHOWN',
      'FOWNER',
      'FSETID',
      'DAC_OVERRIDE',
      'DAC_READ_SEARCH',
      'SETUID',
      'SETGID',
      'SETPCAP',
      'WAKE_ALARM',
      'BLOCK_SUSPEND',
      'AUDIT_CONTROL',
      'SYSLOG',
      'SYS_CHROOT',
      'MKNOD',
    ]);
    expect(hostConfig.Binds).toEqual(['/sys:/sys:rw']);
    expect(hostConfig.DeviceCgroupRules).toEqual(['c *:* rwm', 'b 7:* rwm']);
    // The operator's label=disable is not repeated.
    expect(hostConfig.SecurityOpt).toEqual([
      'apparmor=unconfined',
      'label=disable',
    ]);
    expect(
      (createContainer.mock.calls[0] as [{ Labels: Record<string, string> }])[0]
        .Labels,
    ).toEqual({ 'com.rebroid.container-profile': 'restricted' });
    expect(hostConfig.Devices).toEqual([
      mapping('/dev/ashmem'),
      mapping('/dev/dma_heap'),
      mapping('/dev/uinput'),
      mapping('/dev/fuse'),
      mapping('/dev/loop-control'),
    ]);
  });

  it('keeps the profile when a device was already mapped as required', async () => {
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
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

  it('leaves out only the optional devices the host lacks', async () => {
    const createContainer = jest
      .fn()
      .mockRejectedValueOnce(
        new Error(
          'error gathering device information while adding custom device "/dev/dma_heap": no such file or directory',
        ),
      )
      .mockRejectedValueOnce(new Error('stat /dev/ashmem: no such file'))
      .mockResolvedValue({ id: 'created' });
    await expect(
      provisioner(createContainer).createApplicationContainer({
        ...spec,
        securityProfile: 'restricted',
      }),
    ).resolves.toEqual({ id: 'created' });
    expect(createContainer).toHaveBeenCalledTimes(3);
    expect(submitted(createContainer, 2).Devices).toEqual([
      mapping('/dev/uinput'),
      mapping('/dev/fuse'),
      mapping('/dev/loop-control'),
    ]);
    expect(submitted(createContainer, 2).CapDrop).toEqual(['ALL']);
  });

  it('maps the loop devices the host has, and leaves out only the one that went away', async () => {
    const createContainer = jest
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
    const createContainer = jest.fn().mockResolvedValue({ id: 'created' });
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
      const createContainer = jest.fn();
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
  const createContainer = jest.fn();
  const provisioner = new DockerContainerProvisioningService(
    {
      docker: { createContainer },
      info: jest.fn().mockResolvedValue({ KernelVersion: 'another-kernel' }),
      mutate: (operation: () => Promise<unknown>) => operation(),
      labels: () => ({}),
      errorMessage: (error: Error) => error.message,
      isResourceAlreadyExists: () => false,
    } as never,
    { ensureImage: jest.fn() } as never,
    { findContainerByName: jest.fn() } as never,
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
