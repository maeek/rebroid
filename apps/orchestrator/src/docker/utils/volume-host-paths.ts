import type Dockerode from 'dockerode';
import { posix } from 'node:path';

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
