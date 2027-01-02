import type Dockerode from 'dockerode';
import { managedOwnerOf, resourceLabels } from '../contracts/resource-labels';

/** 64 hexadecimal digits, the same for the same seed. */
export const fakeId = (seed: string) =>
  Buffer.from(seed).toString('hex').padEnd(64, '0').slice(0, 64);

const createdAt = '2026-01-01T00:00:00.000Z';

export interface FakeContainerFields {
  name: string;
  id?: string;
  image?: string;
  imageId?: string;
  running?: boolean;
  hostname?: string;
  labels?: Record<string, string>;
  /** The names of its volumes. */
  volumes?: string[];
  /** The port of the host that its port 5432 is published on. */
  hostPort?: number;
}

/** What the engine says of the mounts it was asked for. It names what nobody did. */
const mountsOf = (
  { Binds, Mounts }: Dockerode.HostConfig = {},
  unnamed: string[] = [],
) => [
  ...(Binds ?? []).map((bind) => {
    const [source, Destination, options = 'rw'] = bind.split(':');
    const mount = { Destination, RW: options !== 'ro' };
    return source.startsWith('/')
      ? { ...mount, Type: 'bind', Source: source }
      : { ...mount, Type: 'volume', Name: source };
  }),
  ...(Mounts ?? []).map(({ Type, Source, Target, ReadOnly }) => ({
    Type,
    Destination: Target,
    RW: !ReadOnly,
    ...(Type === 'volume' && { Name: Source || fakeId(`volume ${Target}`) }),
    ...(Type === 'bind' && { Source }),
  })),
  ...unnamed.map((Destination) => ({
    Type: 'volume',
    Destination,
    RW: true,
    Name: fakeId(`volume ${Destination}`),
  })),
];

export const fakeContainer = ({
  name,
  id = fakeId(name),
  image = 'postgres:17',
  imageId = `sha256:${fakeId(image)}`,
  running = true,
  hostname = id.slice(0, 12),
  labels = {},
  volumes = [],
  hostPort,
}: FakeContainerFields) =>
  ({
    Id: id,
    Name: `/${name}`,
    Created: createdAt,
    Path: 'serve',
    Args: ['--all'],
    Image: imageId,
    State: {
      Status: running ? 'running' : 'exited',
      Running: running,
      StartedAt: createdAt,
    },
    Config: { Hostname: hostname, Image: image, Labels: labels },
    HostConfig: {
      NetworkMode: 'bridge',
      Binds: volumes.map((volume) => `${volume}:/${volume}`),
      ...(hostPort !== undefined && {
        PortBindings: {
          '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: String(hostPort) }],
        },
      }),
    },
    Mounts: mountsOf({
      Binds: volumes.map((volume) => `${volume}:/${volume}`),
    }),
    NetworkSettings: {
      Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '15432' }] },
      Networks: {} as Record<string, { NetworkID: string }>,
    },
  }) as unknown as Dockerode.ContainerInspectInfo;

export const fakeImage = (
  tag: string,
  labels: Record<string, string> = {},
  id = `sha256:${fakeId(tag)}`,
) =>
  ({
    Id: id,
    RepoTags: [tag],
    RepoDigests: [`${tag.split(':')[0]}@sha256:${fakeId(`digest of ${tag}`)}`],
    Created: createdAt,
    Size: 1_000,
    Config: { Labels: labels },
  }) as unknown as Dockerode.ImageInspectInfo;

export const fakeNetwork = (
  name: string,
  labels: Record<string, string> = {},
  id = fakeId(`network ${name}`),
) =>
  ({
    Id: id,
    Name: name,
    Created: createdAt,
    Scope: 'local',
    Driver: 'bridge',
    Internal: false,
    Attachable: false,
    Ingress: false,
    IPAM: { Config: [{ Subnet: '172.20.0.0/16', Gateway: '172.20.0.1' }] },
    Containers: {},
    Labels: labels,
  }) as unknown as Dockerode.NetworkInspectInfo;

export const fakeVolume = (name: string, labels: Record<string, string> = {}) =>
  ({
    Name: name,
    Driver: 'local',
    Mountpoint: `/var/lib/docker/volumes/${name}/_data`,
    CreatedAt: createdAt,
    Scope: 'local',
    Labels: labels,
    Options: null,
  }) as unknown as Dockerode.VolumeInspectInfo;

/** An answer of the engine that is not a success. */
export class FakeEngineAnswer extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

type FakeCreateRequest = Pick<
  Dockerode.ContainerCreateOptions,
  'HostConfig' | 'NetworkingConfig' | 'Labels' | 'Volumes'
> & { Image: string };

const noSuch = (what: string) => new FakeEngineAnswer(404, `No such ${what}`);

/** What the engine of a test has, and what its changes do to it. */
export class FakeEngineState {
  containers: Dockerode.ContainerInspectInfo[] = [];
  images: Dockerode.ImageInspectInfo[] = [];
  networks: Dockerode.NetworkInspectInfo[] = [];
  volumes: Dockerode.VolumeInspectInfo[] = [];
  /** Null for an engine without BuildKit, as Podman. */
  buildCache: { InUse: boolean; Size: number; LastUsedAt: string }[] | null = [
    { InUse: false, Size: 300, LastUsedAt: '2026-01-01T00:00:00Z' },
    { InUse: true, Size: 100, LastUsedAt: '2026-01-01T00:00:00Z' },
  ];
  /** Lines of every container's log, without their times. */
  logLines = ['first', 'second', 'third'];
  info: Record<string, unknown> = {
    Name: 'engine-host',
    ServerVersion: '29.1.0',
    OperatingSystem: 'Ubuntu 26.04 LTS',
    Architecture: 'x86_64',
    KernelVersion: '7.0.0',
    NCPU: 8,
    MemTotal: 16_000_000_000,
    DockerRootDir: '/var/lib/docker',
    Driver: 'overlayfs',
    Containers: 3,
    ContainersRunning: 2,
    ContainersPaused: 0,
    ContainersStopped: 1,
    LoggingDriver: 'json-file',
    SecurityOptions: ['name=seccomp,profile=builtin'],
  };

  /** Without the filters, and the size of what went. */
  pruneBuildCache() {
    if (!this.buildCache) throw new FakeEngineAnswer(404, 'page not found');
    const freed = this.buildCache.filter(({ InUse }) => !InUse);
    this.buildCache = this.buildCache.filter(({ InUse }) => InUse);
    return freed.reduce((sum, { Size }) => sum + Size, 0);
  }

  attach(
    network: Dockerode.NetworkInspectInfo,
    container: Dockerode.ContainerInspectInfo,
    endpoint: object = {},
  ) {
    network.Containers = {
      ...network.Containers,
      [container.Id]: { Name: container.Name.slice(1) },
    } as unknown as Dockerode.NetworkInspectInfo['Containers'];
    container.NetworkSettings.Networks[network.Name] = {
      ...endpoint,
      NetworkID: network.Id,
    } as Dockerode.ContainerInspectInfo['NetworkSettings']['Networks'][string];
  }

  /** By its id, its name or the start of its id, as the engine does. */
  container(reference: string) {
    const found =
      this.containers.find(({ Id }) => Id === reference) ??
      this.containers.find(({ Name }) => Name === `/${reference}`) ??
      this.containers.find(({ Id }) => Id.startsWith(reference));
    if (!found) throw noSuch(`container: ${reference}`);
    return found;
  }

  image(reference: string) {
    const found = this.images.find(
      ({ Id, RepoTags, RepoDigests }) =>
        Id === reference ||
        RepoTags.includes(reference) ||
        RepoDigests.includes(reference),
    );
    if (!found) throw noSuch(`image: ${reference}`);
    return found;
  }

  network(reference: string) {
    const found =
      this.networks.find(({ Id }) => Id === reference) ??
      this.networks.find(({ Name }) => Name === reference) ??
      this.networks.find(({ Id }) => Id.startsWith(reference));
    if (!found) throw noSuch(`network: ${reference}`);
    return found;
  }

  volume(name: string) {
    const found = this.volumes.find(({ Name }) => Name === name);
    if (!found) throw noSuch(`volume: ${name}`);
    return found;
  }

  containersMounting(volume: string) {
    return this.containers.filter(({ Mounts }) =>
      Mounts.some(({ Name }) => Name === volume),
    );
  }

  /** A container as asked for, with the image that has its name now. */
  create(
    name: string,
    { HostConfig, NetworkingConfig, ...config }: FakeCreateRequest,
  ) {
    const image = this.image(config.Image);
    const id = fakeId(`${name} of ${image.Id}`);
    const container = fakeContainer({ name, id, running: false });
    const wanted = Object.keys(config.Volumes ?? {});
    Object.assign(container, {
      Image: image.Id,
      HostConfig,
      Mounts: mountsOf(HostConfig, wanted),
    });
    Object.assign(container.Config, { Hostname: id.slice(0, 12) }, config);
    if (this.containers.some(({ Name }) => Name === `/${name}`))
      throw new FakeEngineAnswer(409, 'name is already in use');
    // The mode decides the first network only when no endpoint is asked for.
    const mode = HostConfig?.NetworkMode ?? 'default';
    const endpoints = Object.entries(NetworkingConfig?.EndpointsConfig ?? {});
    if (endpoints.length === 0 && !/^(?:host|none|container:.*)$/.test(mode))
      endpoints.push([mode === 'default' ? 'bridge' : mode, {}]);
    const joined = endpoints.map(
      ([network, endpoint]) => [this.network(network), endpoint] as const,
    );
    this.containers.push(container);
    for (const [network, endpoint] of joined)
      this.attach(network, container, endpoint);
    return { Id: id, Warnings: [] };
  }

  /** What the registry says about a name. */
  distribution(reference: string) {
    return {
      Descriptor: { digest: `sha256:${fakeId(`digest of ${reference}`)}` },
    };
  }

  processes(reference: string) {
    if (!this.container(reference).State.Running)
      throw new FakeEngineAnswer(409, 'is not running');
    return {
      Titles: ['PID', 'USER', 'COMMAND'],
      Processes: [['42', 'postgres', 'serve --all']],
    };
  }

  start(reference: string) {
    const { State } = this.container(reference);
    if (State.Running) throw new FakeEngineAnswer(304, 'already started');
    Object.assign(State, { Running: true, Status: 'running' });
  }

  stop(reference: string) {
    const { State } = this.container(reference);
    if (!State.Running) throw new FakeEngineAnswer(304, 'already stopped');
    Object.assign(State, { Running: false, Status: 'exited' });
  }

  restart(reference: string) {
    const { State } = this.container(reference);
    if (State.Paused) throw new FakeEngineAnswer(409, 'container is paused');
    Object.assign(State, { Running: true, Status: 'running' });
  }

  kill(reference: string) {
    const { State } = this.container(reference);
    if (!State.Running) throw new FakeEngineAnswer(409, 'is not running');
    Object.assign(State, { Running: false, Paused: false, Status: 'exited' });
  }

  /** Paused, a container still counts as running. */
  pause(reference: string, paused: boolean) {
    const { State } = this.container(reference);
    if (Boolean(State.Paused) === paused)
      throw new FakeEngineAnswer(304, 'nothing to do');
    if (!State.Running) throw new FakeEngineAnswer(409, 'is not running');
    const Status = paused ? 'paused' : 'running';
    Object.assign(State, { Paused: paused, Status });
  }

  rename(reference: string, name: string) {
    const container = this.container(reference);
    const taken = this.containers.find(({ Name }) => Name === `/${name}`);
    if (taken && taken !== container)
      throw new FakeEngineAnswer(409, 'name is already in use');
    container.Name = `/${name}`;
  }

  update(reference: string, changes: object) {
    const container = this.container(reference);
    container.HostConfig = { ...container.HostConfig, ...changes };
    return { Warnings: [] };
  }

  /** Its volumes without a name go along when that is asked for. */
  removeContainer(reference: string, force: boolean, withVolumes = false) {
    const container = this.container(reference);
    if (container.State.Running && !force)
      throw new FakeEngineAnswer(409, 'container is running');
    this.containers = this.containers.filter((one) => one !== container);
    for (const network of this.networks)
      delete network.Containers?.[container.Id];
    if (withVolumes)
      this.volumes = this.volumes.filter(
        ({ Name }) =>
          !/^[0-9a-f]{64}$/.test(Name) ||
          !container.Mounts.some((mount) => mount.Name === Name),
      );
  }

  removeImage(reference: string, force: boolean) {
    const image = this.image(reference);
    if (!force && this.containers.some(({ Image }) => Image === image.Id))
      throw new FakeEngineAnswer(409, 'image is being used by a container');
    this.images = this.images.filter((one) => one !== image);
  }

  removeNetwork(reference: string) {
    const network = this.network(reference);
    if (Object.keys(network.Containers ?? {}).length > 0)
      throw new FakeEngineAnswer(403, 'network has active endpoints');
    this.networks = this.networks.filter((one) => one !== network);
  }

  connect(
    networkReference: string,
    containerReference: string,
    endpoint: Partial<Dockerode.EndpointSettings> = {},
  ) {
    const network = this.network(networkReference);
    const container = this.container(containerReference);
    if (network.Containers?.[container.Id])
      throw new FakeEngineAnswer(
        403,
        `endpoint with name ${container.Name.slice(1)} already exists in network ${network.Name}`,
      );
    // A container gets its addresses when it starts.
    const address = container.State.Running && endpoint.IPAMConfig?.IPv4Address;
    const isTaken = this.containers.some(
      ({ State, NetworkSettings: { Networks } }) =>
        address &&
        State.Running &&
        Networks[network.Name]?.IPAMConfig?.IPv4Address === address,
    );
    if (isTaken) throw new FakeEngineAnswer(403, 'Address already in use');
    this.attach(network, container, endpoint);
  }

  detach(networkReference: string, containerReference: string) {
    const network = this.network(networkReference);
    const container = this.container(containerReference);
    if (!network.Containers?.[container.Id])
      throw new FakeEngineAnswer(
        500,
        `container ${container.Id} is not connected to network ${network.Name}`,
      );
    delete network.Containers[container.Id];
    delete container.NetworkSettings.Networks[network.Name];
  }

  removeVolume(name: string) {
    const volume = this.volume(name);
    if (this.containersMounting(name).length > 0)
      throw new FakeEngineAnswer(409, 'volume is in use');
    this.volumes = this.volumes.filter((one) => one !== volume);
  }

  /** How the engine lists the containers, which differs from how it inspects one. */
  containerRows(containers = this.containers) {
    return containers.map((container) => ({
      Id: container.Id,
      Names: [container.Name],
      Image: container.Config.Image,
      ImageID: container.Image,
      Command: [container.Path, ...container.Args].join(' '),
      Created: Date.parse(container.Created) / 1000,
      Ports: Object.entries(
        (container.HostConfig.PortBindings ?? {}) as Record<
          string,
          { HostIp: string; HostPort: string }[]
        >,
      ).flatMap(([port, bindings]) =>
        bindings.map(({ HostIp, HostPort }) => ({
          PrivatePort: Number(port.split('/')[0]),
          PublicPort: Number(HostPort),
          Type: port.split('/')[1],
          IP: HostIp,
        })),
      ),
      Labels: container.Config.Labels,
      State: container.State.Status,
      Status: container.State.Status,
      Mounts: container.Mounts,
      NetworkSettings: { Networks: container.NetworkSettings.Networks },
    })) as unknown as Dockerode.ContainerInfo[];
  }

  imageRows() {
    return this.images.map((image) => ({
      ...image,
      Created: Date.parse(image.Created) / 1000,
      Labels: image.Config.Labels,
      SharedSize: -1,
      Containers: -1,
    })) as unknown as Dockerode.ImageInfo[];
  }
}

const labelsOf = (kind: string, id: string) => ({
  [resourceLabels.managed]: 'true',
  [resourceLabels.kind]: kind,
  [resourceLabels.reference]: id,
});

/**
 * What the contract suite expects to find: the container `db` runs on the
 * network `lab` with the volume `data` and the image `postgres:17`. The
 * container `web`, the network `empty`, the volume `old` and the image
 * `nginx:1` are free. Everything called `guarded` is refused by
 * `fakeEngineGuard`.
 */
export const seededEngineState = () => {
  const state = new FakeEngineState();
  const machine = labelsOf('lab-machine', 'm1');
  const guarded = labelsOf('guarded', 'g1');
  const db = fakeContainer({ name: 'db', volumes: ['data'], hostPort: 15432 });
  state.containers = [
    db,
    fakeContainer({ name: 'web', image: 'web:1', running: false }),
    fakeContainer({ name: 'machine', image: 'web:1', labels: machine }),
    fakeContainer({ name: 'guarded', image: 'web:1', labels: guarded }),
  ];
  state.images = [
    fakeImage('postgres:17'),
    fakeImage('nginx:1'),
    fakeImage('guarded:1', guarded),
  ];
  state.networks = [
    fakeNetwork('lab'),
    fakeNetwork('empty'),
    fakeNetwork('guarded', guarded),
  ];
  state.volumes = [
    fakeVolume('data'),
    fakeVolume('old'),
    fakeVolume('guarded', guarded),
  ];
  state.attach(state.network('lab'), db);
  state.attach(state.network('lab'), state.container('guarded'));
  return state;
};

export const guardedRefusal = 'This belongs to a guard.';

/** Refuses the changes of everything labelled `guarded`. */
export const fakeEngineGuard = {
  container: () => null,
  networkDetach: () => null,
  labelled: (labels: Readonly<Record<string, string>>) =>
    managedOwnerOf(labels)?.kind === 'guarded' ? guardedRefusal : null,
};
