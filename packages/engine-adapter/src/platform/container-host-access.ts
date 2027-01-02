import type { containerHostAccessKinds } from '@rebroid/core/contracts/docker';
import type Dockerode from 'dockerode';
import { posix } from 'node:path';

/** What the container of whoever asks holds: names of its volumes and paths of its mounts on the host. */
export interface OwnMounts {
  volumes: string[];
  sources: string[];
}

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

/** `libvirt-sock`, `virtqemud-sock`, `virtqemud-admin-sock`, `libvirt-sock-ro` and the like. */
const libvirtSocketName = /^(?:libvirt|virt[a-z]+d)-(?:admin-)?sock(?:-ro)?$/;

/** Host folders that a container may mount neither whole nor in part. */
const hostPaths = [
  '/proc',
  '/sys',
  '/dev',
  '/run',
  '/etc',
  '/root',
  '/var/roothome',
  '/boot',
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  '/var/spool/cron',
  '/var/lib/docker',
  '/var/lib/containers',
  '/var/lib/containerd',
  '/var/lib/kubelet',
  '/var/lib/libvirt',
];

const wholeHome = /^\/home(?:\/[^/]+)?$/;

/** Keys, and the storage of an engine that runs without root, in any folder. */
const privateFolders =
  /\/(?:\.ssh|\.gnupg|\.local\/share\/(?:containers|docker))(?:\/|$)/;

/**
 * Allowed writable too, because most containers mount them without `:ro`, and
 * a write can only change the clock's time zone.
 */
const timeFiles = new Set(['/etc/localtime', '/etc/timezone']);

/** Parts of the folders above that hold no secrets. A write could redirect or mislead the host. */
const readOnlyPaths = [
  '/etc/hostname',
  '/etc/hosts',
  '/etc/resolv.conf',
  '/etc/ssl/certs',
  '/etc/ca-certificates',
  '/usr/share/ca-certificates',
  '/usr/share/zoneinfo',
  '/run/udev',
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

/** `/var/run`, and on some systems `/var/home`, is the same folder as the one without `/var`. */
const normalPath = (path: string) =>
  posix
    .normalize(path)
    .replace(/(?<=.)\/+$/, '')
    .replace(/^\/var(?=\/(?:run|home)(?:\/|$))/, '');

/** Whether the first path is the second one or a folder above it. */
const reaches = (path: string, target: string) =>
  path === target || target.startsWith(path === '/' ? '/' : `${path}/`);

/** Whether a bind mount of this path leads to the host itself and not to ordinary data. */
const opensHost = (source: string, writable: boolean) => {
  if (
    libvirtSocketName.test(posix.basename(source)) ||
    wholeHome.test(source) ||
    privateFolders.test(source)
  )
    return true;
  if (
    !hostPaths.some((path) => reaches(source, path) || reaches(path, source)) ||
    timeFiles.has(source) ||
    harmlessDevices.test(source)
  )
    return false;
  return writable || !readOnlyPaths.some((path) => reaches(path, source));
};

export type CommandRefusal = (typeof containerHostAccessKinds)[number];

/**
 * Why commands from a workflow cannot run in a container, or null when they
 * can. It refuses the known ways from a container to the host or to Rebroid's
 * data. It is not a sandbox: a command still reaches the container's own
 * mounts and networks. The host's network is allowed, because many ordinary
 * containers use it and it leads to the host's ports, not to its files or
 * processes. Only the right to change that network is not. A symlink on the host is not visible here.
 */
export const commandRefusalOf = (
  inspect: Dockerode.ContainerInspectInfo,
  own: OwnMounts | null,
  engineSocketPath: string | null,
): CommandRefusal | null => {
  const host = inspect.HostConfig;
  if (host?.Privileged) return 'privileged';
  if (host?.PidMode && host.PidMode !== 'private') return 'process-namespace';
  if (host?.IpcMode === 'host') return 'ipc-namespace';
  const added = ((host?.CapAdd ?? []) as string[]).map((capability) =>
    capability.toUpperCase().replace(/^CAP_/, ''),
  );
  if (
    added.some((capability) => hostCapabilities.has(capability)) ||
    // Together they change the host's routes and firewall, also Rebroid's rules.
    (host?.NetworkMode === 'host' && added.includes('NET_ADMIN'))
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
  const mounts = (inspect.Mounts ?? []).map(({ Type, Name, Source, RW }) => ({
    volume: Type === 'volume' ? Name : undefined,
    bind: Type === 'bind',
    writable: RW !== false,
    source: Source ? normalPath(Source) : null,
  }));
  const socket = engineSocketPath ? normalPath(engineSocketPath) : null;
  for (const { volume, bind, writable, source } of mounts) {
    if (
      source &&
      (engineSocketNames.has(posix.basename(source)) ||
        (socket && reaches(source, socket)))
    )
      return 'engine-socket';
    if (bind && source && opensHost(source, writable)) return 'host-path';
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

export const ownMountsOf = ({
  Mounts,
}: Dockerode.ContainerInspectInfo): OwnMounts => ({
  volumes: (Mounts ?? []).flatMap(({ Type, Name }) =>
    Type === 'volume' && Name ? [Name] : [],
  ),
  sources: (Mounts ?? []).flatMap(({ Source }) =>
    Source ? [normalPath(Source)] : [],
  ),
});

type VolumeSource = Pick<Dockerode.VolumeInspectInfo, 'Driver' | 'Options'>;

/** File systems of the memory or of another server. */
const foreignFileSystems = new Set([
  'tmpfs',
  'nfs',
  'nfs4',
  'cifs',
  'smb3',
  'ceph',
]);

/**
 * The host folder that a volume is, or null for one with a place of its own.
 * The engine shows such a volume like any other, with a folder below its own
 * storage. Only its options say that it is a bind mount of `/etc`. A disk, or
 * a file system such as `proc` or `overlay`, counts as the whole host. What a
 * volume plugin does is not visible here.
 */
const hostPathOf = ({ Driver, Options }: VolumeSource) => {
  if (Driver !== 'local' || !Options) return null;
  const { type, device, o }: Partial<Record<string, string>> = Options;
  const flags = (o ?? '').split(',');
  // With this flag the kernel does not look at the type.
  if (flags.includes('bind') || flags.includes('rbind'))
    return posix.resolve('/', device ?? '');
  if (!type && !device) return null;
  return foreignFileSystems.has(type ?? '') ? null : '/';
};

/** Adds the host folders behind the volumes of a container to its mounts, as the bind mounts that they are. */
export const withVolumeHostPaths = async (
  inspect: Dockerode.ContainerInspectInfo,
  readVolume: (name: string) => Promise<VolumeSource | null>,
): Promise<Dockerode.ContainerInspectInfo> => {
  const mounts = inspect.Mounts ?? [];
  const behind = await Promise.all(
    mounts.map(async (mount) => {
      if (mount.Type !== 'volume' || !mount.Name) return [];
      const volume = await readVolume(mount.Name);
      const source = volume && hostPathOf(volume);
      return source
        ? [{ ...mount, Type: 'bind' as const, Name: undefined, Source: source }]
        : [];
    }),
  );
  return { ...inspect, Mounts: [...mounts, ...behind.flat()] };
};
