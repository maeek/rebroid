import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { PassThrough } from 'node:stream';
import { DockerContainerLifecycleService } from '../containers/services/docker-container-lifecycle.service';
import { DockerPlatformContainersService } from '../containers/services/docker-platform-containers.service';
import { DockerEngineService } from '../engine/services/docker-engine.service';
import { createLocalEnginePorts } from '../hosts/local-engine-ports';
import { DockerPlatformImagesService } from '../images/services/docker-platform-images.service';
import { DockerPlatformNetworksService } from '../networks/services/docker-platform-networks.service';
import { DockerInventoryService } from './docker-inventory.service';

const container: Dockerode.ContainerInfo = {
  Id: 'container-1',
  Names: ['/app'],
  Image: 'example/image:latest',
  ImageID: 'sha256:image-1',
  Command: 'sleep infinity',
  Created: 1,
  State: 'running',
  Status: 'Up one minute',
  Labels: { 'com.rebroid.managed': 'true' },
  Ports: [],
  Mounts: [],
  HostConfig: { NetworkMode: 'network-1' },
  NetworkSettings: {
    Networks: {
      'network-1': {
        NetworkID: 'network-1',
        EndpointID: 'endpoint-1',
        Gateway: '172.17.0.1',
        IPAddress: '172.17.0.2',
        IPPrefixLen: 16,
        IPv6Gateway: '',
        GlobalIPv6Address: '',
        GlobalIPv6PrefixLen: 0,
        MacAddress: '',
      },
    },
  },
};

const image = {
  Id: container.ImageID,
  RepoTags: [container.Image],
  Created: 1,
} as Dockerode.ImageInfo;

const network = {
  Id: 'network-1',
  Name: 'network-1',
  Driver: 'bridge',
  Scope: 'local',
} as Dockerode.NetworkInspectInfo;

const containerInspect = {
  Id: container.Id,
  Name: '/app',
  Image: container.ImageID,
  Created: new Date(1000).toISOString(),
  Config: { Image: container.Image },
  State: { Status: 'running' },
  NetworkSettings: { Networks: { 'network-1': {} } },
};

function fixture() {
  const engine = new DockerEngineService(
    new ConfigService({
      app: {
        docker: {
          socketPath: '/var/run/docker.sock',
          requestTimeoutMs: 15_000,
          slowRequestWarningMs: 5_000,
          maxConcurrentReads: 4,
          longOperationTimeoutMs: 30_000,
          maxConcurrentLongOperations: 4,
          resourcePrefix: 'rebroid',
        },
      },
    }),
  );
  jest.spyOn(engine.docker, 'ping').mockResolvedValue('OK');
  const listContainers = jest
    .spyOn(engine.docker, 'listContainers')
    .mockResolvedValue([container]);
  const listImages = jest
    .spyOn(engine.docker, 'listImages')
    .mockResolvedValue([image]);
  const listNetworks = jest
    .spyOn(engine.docker, 'listNetworks')
    .mockResolvedValue([network]);
  const inspectContainer = jest.fn().mockResolvedValue(containerInspect);
  const inspectNetwork = jest.fn().mockResolvedValue(network);
  jest
    .spyOn(engine.docker, 'getContainer')
    .mockReturnValue({ inspect: inspectContainer } as never);
  jest
    .spyOn(engine.docker, 'getNetwork')
    .mockReturnValue({ inspect: inspectNetwork } as never);
  const inventory = new DockerInventoryService(engine);
  const lifecycle = new DockerContainerLifecycleService(engine);
  const metadata = {
    enrichPlatformImages: (images: unknown) => Promise.resolve(images),
    enrichPlatformImage: jest.fn((platformImage: object) =>
      Promise.resolve({
        ...platformImage,
        runtimeMetadata: null,
        runtimeMetadataSource: null,
      }),
    ),
  };
  const ports = createLocalEnginePorts(engine, inventory, {} as ConfigService);
  const containers = new DockerPlatformContainersService(
    engine,
    ports,
    lifecycle,
    {} as never,
    metadata as never,
    [],
    { of: async () => null } as never,
  );
  const images = new DockerPlatformImagesService(
    engine,
    ports,
    metadata as never,
  );
  const networks = new DockerPlatformNetworksService(
    engine,
    ports,
    {} as never,
  );
  return {
    engine,
    inventory,
    containers,
    images,
    networks,
    listContainers,
    listImages,
    listNetworks,
    inspectContainer,
    inspectNetwork,
    metadata,
  };
}

describe('Docker display inventory', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reads the summary in one inspection without listing inventory', async () => {
    const {
      containers,
      inspectContainer,
      listContainers,
      listImages,
      listNetworks,
    } = fixture();
    const startedAt = '2026-11-25T10:00:00.000000000Z';
    inspectContainer.mockResolvedValueOnce({
      ...containerInspect,
      Config: { ...containerInspect.Config, Labels: container.Labels },
      State: { ...containerInspect.State, StartedAt: startedAt },
    });

    await expect(
      containers.getPlatformContainerSummary(container.Id),
    ).resolves.toEqual({
      container: {
        id: container.Id,
        shortId: container.Id.slice(0, 12),
        names: ['app'],
        state: 'running',
        managed: true,
        orphaned: false,
        kind: null,
        applicationId: null,
        component: null,
        labels: container.Labels,
      },
      startedAt,
    });
    expect(inspectContainer).toHaveBeenCalledTimes(1);
    expect(listContainers).not.toHaveBeenCalled();
    expect(listImages).not.toHaveBeenCalled();
    expect(listNetworks).not.toHaveBeenCalled();
  });

  it('shares three list calls across the inventory views and keeps detail inspections fresh', async () => {
    const {
      inventory,
      containers,
      images,
      networks,
      listContainers,
      listImages,
      listNetworks,
      inspectContainer,
      inspectNetwork,
      metadata,
    } = fixture();
    await expect(containers.listPlatformContainers()).resolves.toMatchObject([
      { id: container.Id },
    ]);
    const [details, availableImages, availableNetworks, managed] =
      await Promise.all([
        containers.getPlatformContainerDetails(container.Id),
        images.listPlatformImages(),
        networks.listPlatformNetworks(),
        inventory.listManagedContainers(),
      ]);
    expect(details.relatedImage).toMatchObject({
      id: image.Id,
      runtimeMetadata: null,
      runtimeMetadataSource: null,
    });
    expect(metadata.enrichPlatformImage).toHaveBeenCalledWith(
      expect.objectContaining({ id: image.Id }),
      container.Image,
    );
    expect(details.relatedNetworks).toMatchObject([{ id: network.Id }]);
    expect(availableImages).toMatchObject([{ id: image.Id, managed: true }]);
    expect(availableNetworks).toMatchObject([{ id: network.Id }]);
    expect(managed).toEqual([
      {
        id: container.Id,
        name: 'app',
        state: 'running',
        status: container.Status,
      },
    ]);
    const { relatedContainers } = await networks.getPlatformNetworkDetails(
      network.Id,
    );
    expect(relatedContainers).toMatchObject([{ id: container.Id }]);
    expect(relatedContainers[0]).not.toHaveProperty('kind');
    inspectContainer.mockResolvedValueOnce({
      ...containerInspect,
      State: { Status: 'exited' },
      NetworkSettings: { Networks: {} },
    });
    await expect(
      containers.getPlatformContainerDetails(container.Id),
    ).resolves.toMatchObject({
      container: { state: 'exited', status: 'exited', networks: [] },
      relatedNetworks: [],
    });
    expect(listContainers).toHaveBeenCalledTimes(1);
    expect(listImages).toHaveBeenCalledTimes(1);
    expect(listNetworks).toHaveBeenCalledTimes(1);
    expect(inspectContainer).toHaveBeenCalledTimes(2);
    expect(inspectNetwork).toHaveBeenCalledTimes(1);
  });

  it('keeps the managed scope filtered on a cold inventory and expires external changes', async () => {
    jest.useFakeTimers();
    const { inventory, listContainers } = fixture();
    await Promise.all([
      inventory.listManagedContainers(),
      inventory.listManagedContainers(),
    ]);
    expect(listContainers).toHaveBeenCalledTimes(1);
    expect(listContainers).toHaveBeenLastCalledWith({
      abortSignal: expect.any(AbortSignal),
      all: true,
      filters: { label: ['com.rebroid.managed=true'] },
    });
    listContainers.mockResolvedValue([]);
    await jest.advanceTimersByTimeAsync(4_999);
    await expect(inventory.listManagedContainers()).resolves.toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(inventory.listManagedContainers()).resolves.toEqual([]);
    expect(listContainers).toHaveBeenCalledTimes(2);
    await inventory.listContainers();
    expect(listContainers).toHaveBeenLastCalledWith({
      abortSignal: expect.any(AbortSignal),
      all: true,
    });
  });

  it('does not let a pre-mutation inventory flight replace fresh data after the write', async () => {
    const { inventory, listContainers, engine } = fixture();
    let release!: (value: Dockerode.ContainerInfo[]) => void;
    listContainers.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const oldRead = inventory.listContainers();
    await Promise.resolve();
    await engine.mutate(async () => undefined);
    listContainers.mockResolvedValue([]);
    await expect(inventory.listContainers()).resolves.toEqual([]);
    release([container]);
    await expect(oldRead).resolves.toHaveLength(1);
    await expect(inventory.listContainers()).resolves.toEqual([]);
    expect(listContainers).toHaveBeenCalledTimes(2);
  });

  it('serves watched inventory from memory until an event or the watched lifetime', async () => {
    jest.useFakeTimers();
    const { inventory, engine, listContainers, listImages, listNetworks } =
      fixture();
    const events = new PassThrough();
    const getEvents = jest
      .spyOn(engine.streamDocker, 'getEvents')
      .mockResolvedValueOnce(events as never)
      .mockRejectedValue(new Error('connect ENOENT'));
    inventory.watch();
    await jest.advanceTimersByTimeAsync(0);
    expect(getEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: { type: ['container', 'image', 'network', 'volume'] },
      }),
    );

    await Promise.all([
      inventory.listContainers(),
      inventory.listImages(),
      inventory.listNetworks(),
    ]);
    await jest.advanceTimersByTimeAsync(20_000);
    await Promise.all([
      inventory.listContainers(),
      inventory.listImages(),
      inventory.listNetworks(),
    ]);
    expect(listContainers).toHaveBeenCalledTimes(1);
    expect(listImages).toHaveBeenCalledTimes(1);
    expect(listNetworks).toHaveBeenCalledTimes(1);

    // A burst of container events rereads containers and images once, not networks.
    events.write(
      `${JSON.stringify({ Type: 'container', Action: 'create' })}\n`,
    );
    events.write(`${JSON.stringify({ Type: 'container', Action: 'start' })}\n`);
    await jest.advanceTimersByTimeAsync(1_000);
    await Promise.all([
      inventory.listContainers(),
      inventory.listContainers(),
      inventory.listImages(),
      inventory.listNetworks(),
    ]);
    expect(listContainers).toHaveBeenCalledTimes(2);
    expect(listImages).toHaveBeenCalledTimes(2);
    expect(listNetworks).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30_000);
    await inventory.listNetworks();
    expect(listNetworks).toHaveBeenCalledTimes(2);

    // Losing the stream falls back to short-lived snapshots.
    events.end();
    await jest.advanceTimersByTimeAsync(4_999);
    await inventory.listNetworks();
    expect(listNetworks).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    await inventory.listNetworks();
    expect(listNetworks).toHaveBeenCalledTimes(3);
    inventory.unwatch();
  });

  it('treats a read that overlaps an event as already changed', async () => {
    jest.useFakeTimers();
    const { inventory, engine, listContainers } = fixture();
    const events = new PassThrough();
    jest
      .spyOn(engine.streamDocker, 'getEvents')
      .mockResolvedValue(events as never);
    inventory.watch();
    await jest.advanceTimersByTimeAsync(0);

    let release!: (value: Dockerode.ContainerInfo[]) => void;
    listContainers.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const read = inventory.listContainers();
    await jest.advanceTimersByTimeAsync(0);
    events.write(`${JSON.stringify({ Type: 'container', Action: 'die' })}\n`);
    await jest.advanceTimersByTimeAsync(0);
    // A read after the event does not join the flight that started before it.
    const fresh = inventory.listContainers();
    release([container]);
    await Promise.all([read, fresh]);
    expect(listContainers).toHaveBeenCalledTimes(2);
    inventory.unwatch();
  });

  it('lists volumes with the containers that mount them and rereads them on volume events', async () => {
    jest.useFakeTimers();
    const { inventory, engine, listContainers } = fixture();
    const events = new PassThrough();
    jest
      .spyOn(engine.streamDocker, 'getEvents')
      .mockResolvedValue(events as never);
    const listVolumes = jest
      .spyOn(engine.docker, 'listVolumes')
      .mockResolvedValue({
        Volumes: [
          {
            Name: 'rebroid-data-abc-work',
            Driver: 'local',
            Scope: 'local',
            Mountpoint: '/var/lib/docker/volumes/rebroid-data-abc-work/_data',
            Options: null,
            Labels: {
              'com.rebroid.managed': 'true',
              'com.rebroid.application-id': 'app-1',
              'com.rebroid.component': 'volume',
              'com.rebroid.profile': 'work',
            },
            ...{ CreatedAt: '2026-12-01T10:00:00Z' },
          },
          {
            Name: 'scratch',
            Driver: 'local',
            Scope: 'local',
            Mountpoint: '/var/lib/docker/volumes/scratch/_data',
            Options: null,
            Labels: null as never,
          },
        ],
        Warnings: [],
      });
    listContainers.mockResolvedValue([
      {
        ...container,
        Mounts: [
          {
            Type: 'volume',
            Name: 'rebroid-data-abc-work',
            Source: '',
            Destination: '/data',
            Driver: 'local',
            Mode: 'z',
            RW: true,
            Propagation: '',
          },
          {
            Type: 'bind',
            Source: '/tmp',
            Destination: '/tmp',
            Mode: '',
            RW: true,
            Propagation: '',
          },
        ],
      },
    ]);
    inventory.watch();
    await jest.advanceTimersByTimeAsync(0);

    await expect(inventory.listVolumes()).resolves.toEqual([
      {
        name: 'rebroid-data-abc-work',
        driver: 'local',
        scope: 'local',
        createdAt: '2026-12-01T10:00:00Z',
        labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.application-id': 'app-1',
          'com.rebroid.component': 'volume',
          'com.rebroid.profile': 'work',
        },
        managed: true,
        kind: 'android',
        applicationId: 'app-1',
        profile: 'work',
        containers: [{ id: container.Id, name: 'app' }],
      },
      {
        name: 'scratch',
        driver: 'local',
        scope: 'local',
        createdAt: null,
        labels: {},
        managed: false,
        kind: null,
        applicationId: null,
        profile: null,
        containers: [],
      },
    ]);
    await inventory.listVolumes();
    expect(listVolumes).toHaveBeenCalledTimes(1);

    events.write(`${JSON.stringify({ Type: 'volume', Action: 'destroy' })}\n`);
    await jest.advanceTimersByTimeAsync(1_000);
    await inventory.listVolumes();
    expect(listVolumes).toHaveBeenCalledTimes(2);
    inventory.unwatch();
  });

  it('returns an oversized inventory without retaining it', async () => {
    const { inventory, listContainers } = fixture();
    listContainers.mockResolvedValue([
      { ...container, Command: 'x'.repeat(1024 * 1024) },
    ]);
    await expect(inventory.listContainers()).resolves.toHaveLength(1);
    await expect(inventory.listContainers()).resolves.toHaveLength(1);
    expect(listContainers).toHaveBeenCalledTimes(2);
  });
});
