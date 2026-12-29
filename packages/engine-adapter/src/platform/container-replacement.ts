import type Dockerode from 'dockerode';
import { posix } from 'node:path';

type Inspect = Dockerode.ContainerInspectInfo;
/** What an image brings to the containers created from it. */
export type ImageDefaults = Partial<Inspect['Config']>;

/** What an inspect also holds and dockerode's types leave out. */
interface Endpoint {
  NetworkID?: string;
  Aliases?: string[] | null;
  Links?: string[] | null;
  IPAMConfig?: Record<string, unknown> | null;
  DriverOpts?: Record<string, string> | null;
  GwPriority?: number;
  MacAddress?: string;
}

interface VolumeMount {
  Type: string;
  Name?: string;
  Destination: string;
  RW?: boolean;
}

export interface ContainerReplacement {
  create: Dockerode.ContainerCreateOptions;
  /** The other networks, because an older engine takes only one at creation. */
  connect: { network: string; endpoint: Dockerode.EndpointSettings }[];
}

const composeImageLabel = 'com.docker.compose.image';
const defaultBridge = 'bridge';
/** The last two are Podman's, for a container without root. */
const modesWithoutNetworks = /^(?:host|none|pasta|slirp4netns)(?::|$)/;

const same = (one: unknown, other: unknown) =>
  JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (typeof value === 'object' && Object.keys(value).length === 0);

/** The entries of a record that the image did not bring. */
const ownEntries = <Value>(
  values: Record<string, Value> | null | undefined,
  defaults: Record<string, Value> | null | undefined,
) =>
  Object.fromEntries(
    Object.entries(values ?? {}).filter(
      ([key, value]) => !defaults || !same(defaults[key], value),
    ),
  );

const plainDefaults = [
  'User',
  'WorkingDir',
  'StopSignal',
  'Healthcheck',
  'Shell',
  'OnBuild',
] as const;

/**
 * The container's own configuration. An inspect mixes it with what the image
 * brought, which must come from the new image and not be kept from the old.
 */
const ownConfig = (inspect: Inspect, image: ImageDefaults) => {
  const config = { ...inspect.Config } as Record<string, unknown> &
    Inspect['Config'];
  const defaults = image as Record<string, unknown> & ImageDefaults;
  for (const key of plainDefaults)
    if (same(config[key], defaults[key])) delete config[key];
  // An own entrypoint makes the engine leave the image's command out.
  if (same(config.Entrypoint, defaults.Entrypoint)) {
    delete config.Entrypoint;
    if (same(config.Cmd, defaults.Cmd)) delete (config as ImageDefaults).Cmd;
  }
  // Without one the engine would add the image's. An empty text is how to ask for none.
  if (isEmpty(inspect.Config.Entrypoint) && !isEmpty(defaults.Entrypoint))
    config.Entrypoint = [''];
  const broughtEnv = new Set(defaults.Env ?? []);
  config.Env = (config.Env ?? []).filter((entry) => !broughtEnv.has(entry));
  config.Labels = ownEntries(config.Labels, defaults.Labels);
  config.ExposedPorts = ownEntries(config.ExposedPorts, defaults.ExposedPorts);
  config.Volumes = ownEntries(config.Volumes, defaults.Volumes);
  // Docker names a container's host after its id unless told otherwise.
  if (inspect.Id.startsWith(config.Hostname))
    delete (config as ImageDefaults).Hostname;
  return config;
};

/** `/db:/web/database` of an inspect is `db:database` in a request. */
const linkOf = (link: string) => {
  const [target, alias = ''] = link.split(':');
  return `${target.replace(/^\//, '')}:${alias.split('/').at(-1)}`;
};

/** The engine writes a mounted path without what is needless in it. */
const isMountedAt = (path: string, destination: string) =>
  posix.join(path, '/') === posix.join(destination, '/');

/** Keeps volumes that nobody named: the new container would get empty ones. */
const withVolumes = (inspect: Inspect): Dockerode.HostConfig => {
  const { HostConfig } = inspect;
  // Podman tells one CPU limit in two ways, and takes only one of them.
  const twice = HostConfig.NanoCpus ? ['CpuPeriod', 'CpuQuota'] : [];
  const limits = Object.fromEntries(
    Object.entries(HostConfig).filter(([key]) => !twice.includes(key)),
  );
  // One that is only a path stands for a volume without a name.
  const binds = (HostConfig.Binds ?? []).filter((bind) => bind.includes(':'));
  const volumes = ((inspect.Mounts ?? []) as VolumeMount[]).filter(
    ({ Type, Name }) => Type === 'volume' && Name,
  );
  const mounts = (HostConfig.Mounts ?? []).map((mount) => {
    if (mount.Type !== 'volume' || mount.Source) return mount;
    const volume = volumes.find(({ Destination }) =>
      isMountedAt(mount.Target, Destination),
    );
    return volume?.Name ? { ...mount, Source: volume.Name } : mount;
  });
  const named = [
    ...binds.map((bind) => bind.split(':')[1]),
    ...mounts.map(({ Target }) => Target),
  ];
  const unnamed = volumes
    .filter(
      ({ Destination }) =>
        !named.some((path) => isMountedAt(path, Destination)),
    )
    .map(
      ({ Name, Destination, RW }) =>
        `${Name}:${Destination}:${RW === false ? 'ro' : 'rw'}`,
    );
  return {
    ...limits,
    ...(mounts.length > 0 && { Mounts: mounts }),
    Binds: [...binds, ...unnamed],
    ...(HostConfig.Links && { Links: HostConfig.Links.map(linkOf) }),
  };
};

/** Docker derives such an address from the container's IP address. */
const isDerivedAddress = (address: string) => address.startsWith('02:42:');

const endpointOf = (
  inspect: Inspect,
  network: string,
  endpoint: Endpoint,
): Dockerode.EndpointSettings => {
  const aliases = (endpoint.Aliases ?? []).filter(
    (alias) => !inspect.Id.startsWith(alias),
  );
  const { MacAddress: address } = endpoint;
  const settings = {
    ...(network !== defaultBridge && { Aliases: aliases }),
    Links: endpoint.Links,
    IPAMConfig: endpoint.IPAMConfig,
    DriverOpts: endpoint.DriverOpts,
    GwPriority: endpoint.GwPriority || undefined,
    MacAddress: address && !isDerivedAddress(address) ? address : undefined,
  };
  return Object.fromEntries(
    Object.entries(settings).filter(([, value]) => !isEmpty(value)),
  ) as unknown as Dockerode.EndpointSettings;
};

/** What to ask the engine for, to get the same container from another image. */
export const replacementOf = (
  inspect: Inspect,
  /** What the old image brings, or null when the engine no longer has it. */
  oldImage: ImageDefaults | null,
  newImageId: string,
  name: string,
): ContainerReplacement => {
  const config = ownConfig(inspect, oldImage ?? {}) as Partial<
    Inspect['Config']
  >;
  const { ContainerIDFile: _, ...host } = withVolumes(
    inspect,
  ) as Dockerode.HostConfig & { ContainerIDFile?: string };
  const mode = host.NetworkMode ?? 'default';
  const joined = mode.startsWith('container:');
  if (joined || host.UTSMode === 'host') {
    delete config.Hostname;
    delete config.Domainname;
  }
  if (joined) delete config.ExposedPorts;
  // Compose compares it with the image, and would create the container again.
  if (config.Labels?.[composeImageLabel])
    config.Labels = { ...config.Labels, [composeImageLabel]: newImageId };

  const primary = mode === 'default' ? defaultBridge : mode;
  const endpoints =
    joined || modesWithoutNetworks.test(mode)
      ? []
      : Object.entries(
          (inspect.NetworkSettings?.Networks ?? {}) as Record<string, Endpoint>,
        ).map(([network, endpoint]) => ({
          network,
          isPrimary: network === primary || endpoint.NetworkID === primary,
          endpoint: endpointOf(inspect, network, endpoint),
        }));
  // The engine names the first network only at creation. A container that was
  // detached from it since must not come back to it.
  const first = endpoints.find(({ isPrimary }) => isPrimary) ?? endpoints[0];
  const isDetached =
    !joined && !modesWithoutNetworks.test(mode) && !first?.isPrimary;
  return {
    create: {
      ...config,
      name,
      HostConfig: {
        ...host,
        ...(isDetached && { NetworkMode: first?.network ?? 'none' }),
      },
      ...(first && {
        NetworkingConfig: {
          EndpointsConfig: { [first.network]: first.endpoint },
        },
      }),
    } as Dockerode.ContainerCreateOptions,
    connect: endpoints
      .filter((one) => one !== first)
      .map(({ network, endpoint }) => ({ network, endpoint })),
  };
};
