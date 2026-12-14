import { PassThrough } from 'node:stream';
import {
  EgressRouteConflictError,
  type DockerContainerWatchEvent,
} from '../../contracts/docker-egress-networks.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerErrorClassifier } from '../../engine/services/docker-error-classifier.service';
import { DockerNetworkRuntimeService } from '../../networks/services/docker-network-runtime.service';
import { DockerEgressNetworksService } from './docker-egress-networks.service';

const gatewayId = '7d0c1e2f-3a4b-4c5d-8e9f-0a1b2c3d4e5f';

const egressLabels = (id = gatewayId) => ({
  'com.rebroid.managed': 'true',
  'com.rebroid.component': 'egress-network',
  'com.rebroid.egress-gateway-id': id,
  'com.rebroid.resource-prefix': 'rebroid',
});

const pinnedIpam = {
  Config: [
    {
      Subnet: '172.30.0.0/16',
      Gateway: '172.30.0.1',
      IPRange: '172.30.128.0/17',
    },
  ],
};

const createEngine = () => {
  const errors = new DockerErrorClassifier();
  const docker = {
    getContainer: jest.fn(),
    listContainers: jest.fn(),
    listNetworks: jest.fn(),
    getNetwork: jest.fn(),
    createNetwork: jest.fn(),
    version: jest.fn().mockResolvedValue({ Components: [{ Name: 'Engine' }] }),
  };
  const streamDocker = { getEvents: jest.fn() };
  return {
    docker,
    streamDocker,
    resourcePrefix: 'rebroid',
    orchestratorHostname: 'a1b2c3d4e5f6',
    transport: 'local-socket',
    coalesceRead: jest.fn((_key: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
    read: jest.fn((operation: () => Promise<unknown>) => operation()),
    mutate: jest.fn((operation: () => Promise<unknown>) => operation()),
    isResourceAlreadyExists: (error: unknown) =>
      errors.isResourceAlreadyExists(error),
    isDockerConflict: (error: unknown) => errors.isDockerConflict(error),
    isDockerNotFound: (error: unknown) => errors.isDockerNotFound(error),
    isDockerNotModified: (error: unknown) => errors.isDockerNotModified(error),
    isContainerAlreadyConnectedToNetwork: (error: unknown) =>
      errors.isContainerAlreadyConnectedToNetwork(error),
    isContainerAlreadyDisconnectedFromNetwork: (error: unknown) =>
      errors.isContainerAlreadyDisconnectedFromNetwork(error),
    isTransientDockerTransportError: (error: unknown) =>
      errors.isTransientDockerTransportError(error),
    errorMessage: (error: unknown) => errors.errorMessage(error),
  } as unknown as DockerEngineService & {
    docker: typeof docker;
    streamDocker: typeof streamDocker;
  };
};

const createService = (engine = createEngine()) => ({
  engine,
  service: new DockerEgressNetworksService(
    engine,
    new DockerNetworkRuntimeService(engine),
  ),
});

const notFound = Object.assign(new Error('no such network'), {
  statusCode: 404,
});

describe('DockerEgressNetworksService', () => {
  it('names egress networks and bridges from the gateway', () => {
    const { service } = createService();
    expect(service.egressNetworkName(gatewayId)).toBe(
      'rebroid-egress-7d0c1e2f3a4b',
    );
    expect(service.egressBridgeName(999)).toBe('rbeg999');
    expect(() => service.egressBridgeName(1000)).toThrow();
  });

  it('creates an IPv4-only egress network with a pinned subnet and a named bridge', async () => {
    const { engine, service } = createService();
    const probe = {
      inspect: jest.fn().mockResolvedValue({
        IPAM: { Config: [{ Subnet: '172.30.0.0/16', Gateway: '172.30.0.1' }] },
      }),
      remove: jest.fn(),
    };
    const created = {
      inspect: jest.fn().mockResolvedValue({
        Id: 'egress-network-id',
        Name: 'rebroid-egress-7d0c1e2f3a4b',
        Driver: 'bridge',
        EnableIPv6: false,
        Labels: egressLabels(),
        Options: { 'com.docker.network.bridge.name': 'rbeg3' },
        IPAM: pinnedIpam,
      }),
    };
    engine.docker.getNetwork.mockReturnValue({
      inspect: jest.fn().mockRejectedValue(notFound),
    });
    engine.docker.createNetwork
      .mockResolvedValueOnce(probe)
      .mockResolvedValueOnce(created);

    await expect(
      service.createEgressNetwork({
        gatewayId,
        networkName: 'rebroid-egress-7d0c1e2f3a4b',
        bridgeName: 'rbeg3',
      }),
    ).resolves.toEqual({
      id: 'egress-network-id',
      name: 'rebroid-egress-7d0c1e2f3a4b',
      subnet: '172.30.0.0/16',
      hostIp: '172.30.0.1',
      vpnContainerIp: '172.30.0.2',
      bridgeInterface: 'rbeg3',
    });
    expect(engine.docker.createNetwork).toHaveBeenLastCalledWith({
      Name: 'rebroid-egress-7d0c1e2f3a4b',
      Driver: 'bridge',
      Internal: false,
      CheckDuplicate: true,
      EnableIPv6: false,
      Options: { 'com.docker.network.bridge.name': 'rbeg3' },
      Labels: egressLabels(),
      IPAM: { Driver: 'default', Config: pinnedIpam.Config },
    });
  });

  it("reuses the gateway's existing network and refuses one it does not own", async () => {
    const { engine, service } = createService();
    const inspect = jest.fn().mockResolvedValue({
      Id: 'egress-network-id',
      Name: 'rebroid-egress-7d0c1e2f3a4b',
      Driver: 'bridge',
      Labels: egressLabels(),
      Options: { 'com.docker.network.bridge.name': 'rbeg3' },
      IPAM: pinnedIpam,
    });
    engine.docker.getNetwork.mockReturnValue({ inspect });
    const request = {
      gatewayId,
      networkName: 'rebroid-egress-7d0c1e2f3a4b',
      bridgeName: 'rbeg3',
    };

    await expect(service.createEgressNetwork(request)).resolves.toMatchObject({
      vpnContainerIp: '172.30.0.2',
    });
    expect(engine.docker.createNetwork).not.toHaveBeenCalled();

    inspect.mockResolvedValue({
      Id: 'egress-network-id',
      Labels: egressLabels('another-gateway'),
      IPAM: pinnedIpam,
    });
    await expect(service.createEgressNetwork(request)).rejects.toThrow(
      'not managed',
    );
    expect(engine.docker.createNetwork).not.toHaveBeenCalled();
  });

  it('removes only its own egress network, after detaching its containers', async () => {
    const { engine, service } = createService();
    const remove = jest.fn();
    const disconnect = jest.fn();
    const inspect = jest.fn().mockResolvedValue({
      Id: 'egress-network-id',
      Labels: egressLabels('another-gateway'),
      Containers: { 'vpn-id': {} },
    });
    engine.docker.getNetwork.mockReturnValue({ inspect, remove, disconnect });

    await expect(
      service.removeEgressNetwork('rebroid-egress-7d0c1e2f3a4b', gatewayId),
    ).rejects.toThrow('not managed');
    expect(remove).not.toHaveBeenCalled();

    inspect.mockResolvedValue({
      Id: 'egress-network-id',
      Labels: egressLabels(),
      Containers: { 'vpn-id': {} },
    });
    await service.removeEgressNetwork('rebroid-egress-7d0c1e2f3a4b', gatewayId);
    expect(disconnect).toHaveBeenCalledWith({
      Container: 'vpn-id',
      Force: true,
    });
    expect(remove).toHaveBeenCalledTimes(1);

    inspect.mockRejectedValue(notFound);
    await expect(
      service.removeEgressNetwork('rebroid-egress-7d0c1e2f3a4b', gatewayId),
    ).resolves.toBeUndefined();
  });

  describe('attachContainer', () => {
    const attachedAs = (address: string | null) => ({
      Id: 'vpn-id',
      NetworkSettings: {
        Networks: address
          ? {
              'rebroid-egress-7d0c1e2f3a4b': {
                IPAMConfig: { IPv4Address: address },
                IPAddress: address,
                MacAddress: '02:42:AC:1E:00:02',
              },
            }
          : { bridge: { IPAddress: '172.17.0.5' } },
      },
    });

    it('attaches the container with its fixed address', async () => {
      const { engine, service } = createService();
      const connect = jest.fn();
      engine.docker.getContainer.mockReturnValue({
        inspect: jest.fn().mockResolvedValue(attachedAs(null)),
      });
      engine.docker.getNetwork.mockReturnValue({ connect });

      await service.attachContainer(
        'vpn-id',
        'rebroid-egress-7d0c1e2f3a4b',
        '172.30.0.2',
      );
      expect(connect).toHaveBeenCalledWith({
        Container: 'vpn-id',
        EndpointConfig: { IPAMConfig: { IPv4Address: '172.30.0.2' } },
      });
    });

    it('leaves a container already on its fixed address alone and lists its interfaces from one inspect', async () => {
      const { engine, service } = createService();
      const inspect = jest.fn().mockResolvedValue(attachedAs('172.30.0.2'));
      engine.docker.getContainer.mockReturnValue({ inspect });
      await expect(
        service.attachContainer(
          'vpn-id',
          'rebroid-egress-7d0c1e2f3a4b',
          '172.30.0.2',
        ),
      ).resolves.toEqual([
        {
          networkName: 'rebroid-egress-7d0c1e2f3a4b',
          mac: '02:42:ac:1e:00:02',
          ip: '172.30.0.2',
        },
      ]);
      expect(engine.docker.getNetwork).not.toHaveBeenCalled();
      expect(inspect).toHaveBeenCalledTimes(1);
    });

    it('keeps an attachment the compose file made, whatever its address', async () => {
      const { engine, service } = createService();
      const attached = attachedAs('172.30.128.4');
      Object.assign(
        attached.NetworkSettings.Networks['rebroid-egress-7d0c1e2f3a4b']!,
        { NetworkID: 'egress-network-id' },
      );
      engine.docker.getContainer.mockReturnValue({
        inspect: jest.fn().mockResolvedValue(attached),
      });
      const connect = jest.fn();
      engine.docker.getNetwork.mockReturnValue({
        inspect: jest.fn().mockResolvedValue({ Id: 'egress-network-id' }),
        connect,
      });

      await expect(
        service.attachContainer(
          'vpn-id',
          'rebroid-egress-7d0c1e2f3a4b',
          '172.30.0.2',
        ),
      ).resolves.toEqual([
        {
          networkName: 'rebroid-egress-7d0c1e2f3a4b',
          mac: '02:42:ac:1e:00:02',
          ip: '172.30.128.4',
        },
      ]);
      // Re-attaching would fail on the running VPN's tunnel routes.
      expect(connect).not.toHaveBeenCalled();
    });

    it('re-attaches over an endpoint left from a removed network of the same name', async () => {
      const { engine, service } = createService();
      const stale = attachedAs('172.31.0.2');
      Object.assign(
        stale.NetworkSettings.Networks['rebroid-egress-7d0c1e2f3a4b']!,
        { NetworkID: 'removed-network-id' },
      );
      engine.docker.getContainer.mockReturnValue({
        inspect: jest
          .fn()
          .mockResolvedValueOnce(stale)
          .mockResolvedValue(attachedAs('172.30.0.2')),
      });
      const connect = jest.fn();
      const disconnect = jest.fn();
      engine.docker.getNetwork.mockReturnValue({
        inspect: jest.fn().mockResolvedValue({ Id: 'egress-network-id' }),
        connect,
        disconnect,
      });

      await service.attachContainer(
        'vpn-id',
        'rebroid-egress-7d0c1e2f3a4b',
        '172.30.0.2',
      );
      expect(disconnect).toHaveBeenCalledWith({
        Container: 'vpn-id',
        Force: true,
      });
      expect(connect).toHaveBeenCalledWith({
        Container: 'vpn-id',
        EndpointConfig: { IPAMConfig: { IPv4Address: '172.30.0.2' } },
      });
    });

    it("reports Docker's refusal over the tunnel's routes as a route conflict", async () => {
      const { engine, service } = createService();
      const refusal = Object.assign(
        new Error(
          '(HTTP code 500) server error - failed to add interface veth1587de2 to sandbox: error setting interface "veth1587de2" IP to 172.30.0.2/16: cannot program address 172.30.0.2/16 in sandbox interface because it conflicts with existing route {Ifindex: 7 Dst: 128.0.0.0/1 Src: <nil> Gw: 10.7.7.1 Flags: [] Table: 254 Realm: 0}',
        ),
        { statusCode: 500 },
      );
      engine.docker.getContainer.mockReturnValue({
        inspect: jest.fn().mockResolvedValue(attachedAs(null)),
      });
      engine.docker.getNetwork.mockReturnValue({
        connect: jest.fn().mockRejectedValue(refusal),
      });

      const error = await service
        .attachContainer('vpn-id', 'rebroid-egress-7d0c1e2f3a4b', '172.30.0.2')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(EgressRouteConflictError);
      expect(error).toMatchObject({
        networkName: 'rebroid-egress-7d0c1e2f3a4b',
        address: '172.30.0.2',
        route: '128.0.0.0/1 via 10.7.7.1',
      });
    });
  });

  it("lists this stack's egress networks with their gateway ids", async () => {
    const { engine, service } = createService();
    engine.docker.listNetworks.mockResolvedValue([
      { Name: 'rebroid-egress-a', Labels: egressLabels('a') },
      { Name: 'rebroid-egress-b', Labels: egressLabels('b') },
      {
        Name: 'unlabelled',
        Labels: { ...egressLabels(), 'com.rebroid.egress-gateway-id': '' },
      },
      // A label filter is a request; the labels are checked again here.
      {
        Name: 'other-egress-c',
        Labels: {
          ...egressLabels('c'),
          'com.rebroid.resource-prefix': 'other',
        },
      },
    ]);

    await expect(service.listEgressNetworks()).resolves.toEqual([
      { name: 'rebroid-egress-a', gatewayId: 'a' },
      { name: 'rebroid-egress-b', gatewayId: 'b' },
    ]);
    expect(engine.docker.listNetworks).toHaveBeenCalledWith({
      filters: {
        label: [
          'com.rebroid.managed=true',
          'com.rebroid.component=egress-network',
          'com.rebroid.resource-prefix=rebroid',
        ],
      },
    });
  });

  it('refuses to remove an egress network of another resource prefix', async () => {
    const { engine, service } = createService();
    const remove = jest.fn();
    engine.docker.getNetwork.mockReturnValue({
      inspect: jest.fn().mockResolvedValue({
        Id: 'egress-network-id',
        Labels: { ...egressLabels(), 'com.rebroid.resource-prefix': 'other' },
        Containers: {},
      }),
      remove,
    });

    await expect(
      service.removeEgressNetwork('rebroid-egress-7d0c1e2f3a4b', gatewayId),
    ).rejects.toThrow('not managed');
    expect(remove).not.toHaveBeenCalled();
  });

  it("says why the gateway's existing network cannot serve it", async () => {
    const { engine, service } = createService();
    const request = {
      gatewayId,
      networkName: 'rebroid-egress-7d0c1e2f3a4b',
      bridgeName: 'rbeg3',
    };
    const inspect = jest.fn();
    engine.docker.getNetwork.mockReturnValue({ inspect });
    const network = {
      Id: 'egress-network-id',
      Name: request.networkName,
      Driver: 'bridge',
      Labels: egressLabels(),
      Options: { 'com.docker.network.bridge.name': 'rbeg3' },
      IPAM: pinnedIpam,
    };

    inspect.mockResolvedValue(network);
    await expect(service.egressNetworkProblem(request)).resolves.toBeNull();

    inspect.mockRejectedValue(notFound);
    await expect(service.egressNetworkProblem(request)).resolves.toBeNull();

    inspect.mockResolvedValue({
      ...network,
      IPAM: { Config: [{ Subnet: '172.30.0.0/16' }] },
    });
    await expect(service.egressNetworkProblem(request)).resolves.toMatch(
      /no pinned IPv4 subnet/,
    );

    inspect.mockResolvedValue({
      ...network,
      Options: { 'com.docker.network.bridge.name': 'rbeg9' },
    });
    await expect(service.egressNetworkProblem(request)).resolves.toMatch(
      /bridge rbeg9 instead of rbeg3/,
    );

    inspect.mockResolvedValue({ ...network, Labels: egressLabels('another') });
    await expect(service.egressNetworkProblem(request)).rejects.toThrow(
      'not managed',
    );
  });

  it("lists the containers that share the VPN container's network namespace, except Rebroid's", async () => {
    const { engine, service } = createService();
    const container = (
      id: string,
      name: string,
      networkMode: string,
      extra: Record<string, unknown> = {},
    ) => ({
      Id: id,
      Names: [`/${name}`],
      Image: 'x',
      State: 'running',
      Labels: {},
      HostConfig: { NetworkMode: networkMode },
      ...extra,
    });
    engine.docker.listContainers.mockResolvedValue([
      container('vpn-id', 'surfshark', 'torrents_network0'),
      container('tx-id', 'transmission', 'container:vpn-id'),
      container('web-id', 'webui', 'container:surfshark', { State: 'exited' }),
      container('adapter-id', 'rebroid-egress-adapter-1', 'container:vpn-id', {
        Labels: { 'com.rebroid.managed': 'true' },
      }),
      container('other-id', 'other', 'container:another-vpn'),
      container('bridge-id', 'bridged', 'bridge'),
    ]);

    await expect(
      service.listNamespaceDependents('vpn-id', 'surfshark'),
    ).resolves.toEqual([
      { id: 'tx-id', name: 'transmission', running: true },
      { id: 'web-id', name: 'webui', running: false },
    ]);
    expect(engine.docker.listContainers).toHaveBeenCalledWith(
      expect.objectContaining({ all: true }),
    );
  });

  it('stops, starts and restarts a container, ignoring one already in that state', async () => {
    const { engine, service } = createService();
    const notModified = Object.assign(new Error('not modified'), {
      statusCode: 304,
    });
    const handle = {
      stop: jest
        .fn()
        .mockRejectedValueOnce(notModified)
        .mockResolvedValue(undefined),
      start: jest
        .fn()
        .mockRejectedValueOnce(notModified)
        .mockResolvedValue(undefined),
      restart: jest.fn().mockResolvedValue(undefined),
    };
    engine.docker.getContainer.mockReturnValue(handle);

    await service.stopContainer('vpn-id', 10);
    await service.stopContainer('vpn-id', 10);
    await service.startContainer('vpn-id');
    await service.startContainer('vpn-id');
    await service.restartContainer('tx-id', 10);

    expect(handle.stop).toHaveBeenCalledWith({ t: 10 });
    expect(handle.start).toHaveBeenCalledTimes(2);
    expect(handle.restart).toHaveBeenCalledWith({ t: 10 });
    expect(engine.mutate).toHaveBeenCalledTimes(5);
  });

  it("returns the attached container's Docker-managed interfaces", async () => {
    const { engine, service } = createService();
    engine.docker.getContainer.mockReturnValue({
      inspect: jest.fn().mockResolvedValue({
        NetworkSettings: {
          Networks: {
            bridge: {
              MacAddress: '02:42:AC:11:00:05',
              IPAddress: '172.17.0.5',
            },
            'rebroid-egress-7d0c1e2f3a4b': {
              MacAddress: '02:42:ac:1e:00:02',
              IPAddress: '172.30.0.2',
            },
            starting: { MacAddress: '', IPAddress: '' },
          },
        },
      }),
    });

    await expect(
      service.attachContainer(
        'vpn-id',
        'rebroid-egress-7d0c1e2f3a4b',
        '172.30.0.2',
      ),
    ).resolves.toEqual([
      { networkName: 'bridge', mac: '02:42:ac:11:00:05', ip: '172.17.0.5' },
      {
        networkName: 'rebroid-egress-7d0c1e2f3a4b',
        mac: '02:42:ac:1e:00:02',
        ip: '172.30.0.2',
      },
    ]);
  });

  it('resolves bridge interfaces by engine and returns null for a missing network', async () => {
    const { engine, service } = createService();
    const inspect = jest
      .fn()
      .mockResolvedValueOnce({
        Id: 'abcdef123456'.padEnd(64, '0'),
        Driver: 'bridge',
      })
      .mockRejectedValueOnce(notFound);
    engine.docker.getNetwork.mockReturnValue({ inspect });

    await expect(service.getBridgeInterface('rebroid-net-app')).resolves.toBe(
      'br-abcdef123456',
    );
    await expect(service.getBridgeInterface('gone')).resolves.toBeNull();
  });

  it('finds a container by its exact name', async () => {
    const { engine, service } = createService();
    engine.docker.listContainers.mockResolvedValue([
      { Id: 'other', Names: ['/gluetun-2'], Image: 'x', State: 'running' },
      {
        Id: 'vpn-id',
        Names: ['/gluetun'],
        Image: 'qmcgaw/gluetun',
        State: 'exited',
        Labels: {
          'com.docker.compose.service': 'vpn',
          'com.docker.compose.project': 'torrents',
        },
        NetworkSettings: {
          Networks: {
            torrents_network0: {},
            shared: {},
            'rebroid-egress-7d0c1e2f3a4b': {},
          },
        },
      },
    ]);

    await expect(service.findContainerByName('gluetun')).resolves.toEqual({
      id: 'vpn-id',
      name: 'gluetun',
      image: 'qmcgaw/gluetun',
      state: 'exited',
      running: false,
      composeService: 'vpn',
      composeNetworks: [
        { name: 'network0', external: false },
        { name: 'shared', external: true },
      ],
      networkNames: [
        'torrents_network0',
        'shared',
        'rebroid-egress-7d0c1e2f3a4b',
      ],
    });
    await expect(service.findContainerByName('wireguard')).resolves.toBeNull();
  });

  it('lists running containers that are not Rebroid resources as candidates', async () => {
    const { engine, service } = createService();
    const container = (
      id: string,
      name: string,
      image: string,
      extra: Record<string, unknown> = {},
    ) => ({
      Id: id,
      Names: [`/${name}`],
      Image: image,
      State: 'running',
      Labels: {},
      HostConfig: { NetworkMode: 'bridge' },
      ...extra,
    });
    engine.docker.listContainers.mockResolvedValue([
      container('vpn-id', 'gluetun', 'qmcgaw/gluetun:latest'),
      container('device-id', 'rebroid-app-1', 'redroid/redroid:14', {
        Labels: { 'com.rebroid.managed': 'true' },
      }),
      container('a1b2c3d4e5f6'.padEnd(64, '9'), 'rebroid-rebroid-1', 'x'),
      container(
        'sidecar-id',
        'display',
        'ghcr.io/maeek/rebroid/display-sidecar:latest',
      ),
      container('local-id', 'local', 'localhost/rebroid/egress-adapter:local'),
      container('host-id', 'host-vpn', 'wg', {
        HostConfig: { NetworkMode: 'host' },
      }),
      container('shared-id', 'shared', 'wg', {
        HostConfig: { NetworkMode: 'container:vpn-id' },
      }),
      container('stopped-id', 'stopped', 'wg', { State: 'exited' }),
    ]);

    await expect(service.listCandidateContainers()).resolves.toEqual([
      {
        id: 'vpn-id',
        name: 'gluetun',
        image: 'qmcgaw/gluetun:latest',
        state: 'running',
      },
    ]);
  });

  describe('watchContainerEvents', () => {
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const event = (body: Record<string, unknown>) =>
      `${JSON.stringify({ time: 1_800_000_000, ...body })}\n`;

    it('subscribes to container and network events and reports those of the named container', async () => {
      const { engine, service } = createService();
      const stream = new PassThrough();
      engine.streamDocker.getEvents.mockResolvedValue(stream);
      engine.docker.listContainers.mockResolvedValue([
        { Id: 'old-id', Names: ['/gluetun'], Image: 'x', State: 'running' },
      ]);
      const events: DockerContainerWatchEvent[] = [];

      const unsubscribe = service.watchContainerEvents('gluetun', (item) =>
        events.push(item),
      );
      await flush();
      expect(engine.streamDocker.getEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: {
            type: ['container', 'network'],
            event: [
              'create',
              'start',
              'die',
              'destroy',
              'connect',
              'disconnect',
            ],
          },
        }),
      );

      stream.write(
        event({
          Type: 'container',
          Action: 'die',
          Actor: { ID: 'unrelated', Attributes: { name: 'gluetun-2' } },
        }),
      );
      stream.write(
        event({
          Type: 'network',
          Action: 'disconnect',
          Actor: {
            ID: 'net-id',
            Attributes: { container: 'old-id', name: 'rebroid-egress-x' },
          },
        }),
      );
      stream.write(
        event({
          Type: 'container',
          Action: 'create',
          Actor: { ID: 'new-id', Attributes: { name: 'gluetun' } },
        }),
      );
      stream.write(
        event({
          Type: 'network',
          Action: 'connect',
          Actor: {
            ID: 'net-id',
            Attributes: { container: 'new-id', name: 'rebroid-egress-x' },
          },
        }),
      );
      stream.write(
        event({
          Type: 'network',
          Action: 'connect',
          Actor: { ID: 'net-id', Attributes: { container: 'someone-else' } },
        }),
      );
      await flush();

      const at = new Date(1_800_000_000_000).toISOString();
      expect(events).toEqual([
        { type: 'resync', at: expect.any(String) },
        {
          type: 'network',
          action: 'disconnect',
          containerId: 'old-id',
          networkId: 'net-id',
          networkName: 'rebroid-egress-x',
          at,
        },
        { type: 'container', action: 'create', containerId: 'new-id', at },
        {
          type: 'network',
          action: 'connect',
          containerId: 'new-id',
          networkId: 'net-id',
          networkName: 'rebroid-egress-x',
          at,
        },
      ]);

      unsubscribe();
      expect(stream.destroyed).toBe(true);
    });

    it('resubscribes after the stream ends and reports a resync', async () => {
      jest.useFakeTimers();
      try {
        const { engine, service } = createService();
        const first = new PassThrough();
        const second = new PassThrough();
        engine.streamDocker.getEvents
          .mockResolvedValueOnce(first)
          .mockResolvedValueOnce(second);
        engine.docker.listContainers.mockResolvedValue([]);
        const events: DockerContainerWatchEvent[] = [];
        const unsubscribe = service.watchContainerEvents('gluetun', (item) =>
          events.push(item),
        );
        await jest.advanceTimersByTimeAsync(0);
        first.end();
        await jest.advanceTimersByTimeAsync(1_000);

        expect(engine.streamDocker.getEvents).toHaveBeenCalledTimes(2);
        expect(events.map(({ type }) => type)).toEqual(['resync', 'resync']);
        unsubscribe();
        await jest.advanceTimersByTimeAsync(60_000);
        expect(engine.streamDocker.getEvents).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
