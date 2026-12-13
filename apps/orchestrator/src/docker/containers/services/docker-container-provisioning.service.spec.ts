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
      privileged: true,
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
    privileged: true,
    persistentData: false,
  };
  const provisioner = (
    createContainer: jest.Mock,
    existing?: { Id: string },
    inspect?: unknown,
  ) =>
    new DockerContainerProvisioningService(
      {
        docker: {
          createContainer,
          getContainer: jest.fn((id: string) => ({ id })),
        },
        mutate: (operation: () => Promise<unknown>) => operation(),
        labels: () => ({}),
        errorMessage: (error: Error) => error.message,
      } as never,
      { ensureImage: jest.fn() } as never,
      {
        findContainerByName: jest.fn().mockResolvedValue(existing),
        inspectContainer: jest.fn().mockResolvedValue(inspect),
      } as never,
    );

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
      HostConfig: {},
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
