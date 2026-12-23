import { posix } from 'node:path';
import type Dockerode from 'dockerode';
import { isRebroidServiceImage } from '../egress/utils/egress-resources';

const rebroidLabelPrefix = 'com.rebroid.';
const composeProjectLabel = 'com.docker.compose.project';
const maxJoinDepth = 3;

/** What the rules below read, from an inspect or from a row of the container list. */
export interface ContainerFacts {
  id: string;
  name: string;
  hostname: string | null;
  labels: Record<string, string>;
  image: string;
  /** Network, process and IPC modes. The list only knows the network mode. */
  namespaceModes: string[];
}

export const factsOfInspect = (
  inspect: Dockerode.ContainerInspectInfo,
): ContainerFacts => ({
  id: inspect.Id,
  name: inspect.Name.replace(/^\//, ''),
  hostname: inspect.Config?.Hostname || null,
  labels: inspect.Config?.Labels ?? {},
  image: inspect.Config?.Image ?? '',
  namespaceModes: [
    inspect.HostConfig?.NetworkMode,
    inspect.HostConfig?.PidMode,
    inspect.HostConfig?.IpcMode,
  ].filter((mode): mode is string => Boolean(mode)),
});

/** The container's own name. A link adds aliases such as `/web/db` for the container `db`. */
export const ownNameOf = (names: readonly string[]) =>
  names
    .map((name) => name.replace(/^\//, ''))
    .find((name) => name && !name.includes('/')) ?? null;

export const factsOfListed = (
  container: Dockerode.ContainerInfo,
): ContainerFacts => ({
  id: container.Id,
  name: ownNameOf(container.Names ?? []) ?? '',
  hostname: null,
  labels: container.Labels ?? {},
  image: container.Image,
  namespaceModes: [container.HostConfig?.NetworkMode].filter(Boolean),
});

export const composeProjectOf = ({ labels }: Pick<ContainerFacts, 'labels'>) =>
  labels[composeProjectLabel] || null;

/** What identifies Rebroid on this engine. */
export interface RebroidIdentity {
  /** The orchestrator's own container, or null when it does not run in one. */
  container: {
    id: string;
    hostname: string;
    composeProject: string | null;
    /** Names of its volumes and paths of its mounts on the host. */
    volumes: string[];
    sources: string[];
  } | null;
  displaySidecar: { id?: string; name: string };
}

export type ProtectionReason =
  | 'orchestrator'
  | 'label'
  | 'compose-project'
  | 'service-image'
  | 'display-sidecar'
  | 'joined';

const ownProtection = (
  container: ContainerFacts,
  { container: own, displaySidecar }: RebroidIdentity,
): ProtectionReason | null => {
  if (own && (container.id === own.id || container.hostname === own.hostname))
    return 'orchestrator';
  if (
    Object.keys(container.labels).some((label) =>
      label.startsWith(rebroidLabelPrefix),
    )
  )
    return 'label';
  if (own?.composeProject && composeProjectOf(container) === own.composeProject)
    return 'compose-project';
  if (isRebroidServiceImage(container.image)) return 'service-image';
  if (
    container.name === displaySidecar.name ||
    (displaySidecar.id && container.id.startsWith(displaySidecar.id))
  )
    return 'display-sidecar';
  return null;
};

/**
 * Why a container belongs to Rebroid, or null when it does not. A container
 * that shares a namespace with a protected one is protected too, and so is one
 * whose partner `lookup` cannot find: a restart or a command would reach both.
 */
export const protectionOf = async (
  container: ContainerFacts,
  rebroid: RebroidIdentity,
  lookup: (reference: string) => Promise<ContainerFacts | null>,
  depth = 0,
): Promise<ProtectionReason | null> => {
  const own = ownProtection(container, rebroid);
  if (own) return own;
  for (const mode of container.namespaceModes) {
    if (!mode.startsWith('container:')) continue;
    if (depth === maxJoinDepth) return 'joined';
    const joined = await lookup(mode.slice('container:'.length));
    if (!joined || (await protectionOf(joined, rebroid, lookup, depth + 1)))
      return 'joined';
  }
  return null;
};

const hostCapabilities = new Set([
  'ALL',
  'SYS_ADMIN',
  'SYS_PTRACE',
  'SYS_MODULE',
  'SYS_RAWIO',
  'DAC_READ_SEARCH',
  'BPF',
]);

const engineSocketNames = new Set([
  'docker.sock',
  'podman.sock',
  'containerd.sock',
  'crio.sock',
]);

const hostPaths = [
  '/proc',
  '/sys',
  '/dev',
  '/run',
  '/var/run',
  '/etc',
  '/root',
  '/boot',
  '/usr',
  '/var/lib/docker',
  '/var/lib/containers',
  '/var/lib/containerd',
];

/**
 * Host devices that lead neither to a disk nor to the memory of the host. Any
 * other one counts as access to the host, because a name such as
 * `/dev/disk/by-label/data` or `/dev/backup` does not say what it is.
 */
const harmlessDevices =
  /^\/dev\/(?:tty(?:USB|ACM|AMA|S)\d+|serial\/.+|dri(?:\/.+)?|kfd|nvidia[^/]*|nvidia-caps\/.+|snd(?:\/.+)?|video\d+|input(?:\/.+)?|hidraw\d+|net\/tun|kvm|fuse|u?random|null|zero)$/;

/** Major numbers of character devices that reach the memory (1) or the disks (21) of the host. */
const hostCharacterMajors = new Set(['1', '21']);

/** A rule such as `c 188:* rwm`: a kind, a major and a minor number, and the access. */
const opensHostDevice = (rule: string) => {
  const major = /^c\s+(\d+):/.exec(rule.trim())?.[1];
  return major === undefined || hostCharacterMajors.has(major);
};

const normalPath = (path: string) =>
  posix.normalize(path).replace(/(?<=.)\/+$/, '');

/** Whether the first path is the second one or a folder above it. */
const reaches = (path: string, target: string) =>
  path === target || target.startsWith(path === '/' ? '/' : `${path}/`);

export type CommandRefusal =
  | 'privileged'
  | 'process-namespace'
  | 'ipc-namespace'
  | 'capability'
  | 'device'
  | 'engine-socket'
  | 'host-path'
  | 'rebroid-data';

/**
 * Why commands from a workflow cannot run in a container, or null when they
 * can. It refuses the known ways from a container to the host or to Rebroid's
 * data. It is not a sandbox: a command still reaches the container's own
 * mounts and networks.
 */
export const commandRefusalOf = (
  inspect: Dockerode.ContainerInspectInfo,
  { container: own }: RebroidIdentity,
  engineSocketPath: string | null,
): CommandRefusal | null => {
  const host = inspect.HostConfig;
  if (host?.Privileged) return 'privileged';
  if (host?.PidMode && host.PidMode !== 'private') return 'process-namespace';
  if (host?.IpcMode === 'host') return 'ipc-namespace';
  const added = (host?.CapAdd ?? []) as string[];
  if (
    added.some((capability) =>
      hostCapabilities.has(capability.toUpperCase().replace(/^CAP_/, '')),
    )
  )
    return 'capability';
  const devices = (host?.Devices ?? []) as { PathOnHost?: string }[];
  if (
    devices.some(
      ({ PathOnHost }) => !harmlessDevices.test(normalPath(PathOnHost ?? '')),
    ) ||
    (host?.DeviceCgroupRules ?? []).some(opensHostDevice)
  )
    return 'device';
  const mounts = (inspect.Mounts ?? []).map(({ Type, Name, Source }) => ({
    volume: Type === 'volume' ? Name : undefined,
    bind: Type === 'bind',
    source: Source ? normalPath(Source) : null,
  }));
  const socket = engineSocketPath ? normalPath(engineSocketPath) : null;
  for (const { volume, bind, source } of mounts) {
    if (
      source &&
      (engineSocketNames.has(posix.basename(source)) ||
        (socket && reaches(source, socket)))
    )
      return 'engine-socket';
    if (bind && source && hostPaths.some((path) => reaches(source, path)))
      return 'host-path';
    if (volume && own?.volumes.includes(volume)) return 'rebroid-data';
    if (
      source &&
      own?.sources.some(
        (path) => reaches(source, path) || reaches(path, source),
      )
    )
      return 'rebroid-data';
  }
  return null;
};

/** The orchestrator's own container, as the rules above need it. */
export const rebroidContainerOf = (
  inspect: Dockerode.ContainerInspectInfo,
  hostname: string,
): NonNullable<RebroidIdentity['container']> => ({
  id: inspect.Id,
  hostname,
  composeProject: composeProjectOf(factsOfInspect(inspect)),
  volumes: (inspect.Mounts ?? []).flatMap(({ Type, Name }) =>
    Type === 'volume' && Name ? [Name] : [],
  ),
  sources: (inspect.Mounts ?? []).flatMap(({ Source }) =>
    Source ? [normalPath(Source)] : [],
  ),
});
