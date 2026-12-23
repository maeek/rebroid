import type { HostConfig, MountSettings } from 'dockerode';
import type { RedroidContainerProfile } from '../../config/redroid-container-profile';
import { hardenedSeccompProfile } from './hardened-seccomp-profile';
import {
  dockerDeviceMappingsMatch,
  parseDockerDeviceMappings,
  type DockerDeviceMapping,
} from './docker-device-mapping';

// What Android's init needs without --privileged, after remote-android/redroid-doc#939.
const restrictedCapabilities = [
  'SYS_ADMIN', // init mounts binderfs, cgroups and bpf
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
  'AUDIT_CONTROL', // logd
  'SYSLOG', // logd
  'SYS_CHROOT', // init switches mount namespaces with setns on Android 16
  'MKNOD', // ueventd creates the nodes of new loop devices
];

// Mapped when the host has them, as --privileged would expose them.
const restrictedOptionalDevices = [
  '/dev/dma_heap:/dev/dma_heap:rwm', // MediaCodec, used by the scrcpy encoder
  '/dev/uinput:/dev/uinput:rwm',
  '/dev/fuse:/dev/fuse:rwm', // /sdcard
  '/dev/loop-control:/dev/loop-control:rwm', // apexd
];

// apexd mounts the system modules (APEX) of newer Android versions from loop devices, block major 7.
const loopDeviceCgroupRule = 'b 7:* rwm';
const loopDevicePath = /^\/dev\/loop\d+$/;

interface RedroidContainerProfileHostConfig {
  hostConfig: Pick<
    HostConfig,
    | 'Privileged'
    | 'CapAdd'
    | 'CapDrop'
    | 'Binds'
    | 'Mounts'
    | 'DeviceCgroupRules'
  >;
  securityOptions: string[];
  optionalDevices: string[];
}

/** What the hardened profile needs to know about the host. */
export interface RedroidContainerHost {
  /** The character device major binder registered, from the host's `/proc/devices`. */
  binderMajor: number | null;
}

export class HardenedProfileUnavailableError extends Error {
  constructor() {
    super(
      'The hardened container profile needs the host binder device number, which Rebroid could not read from the host. Choose the restricted profile, or run the orchestrator on the same host as the container engine.',
    );
    this.name = 'HardenedProfileUnavailableError';
  }
}

const restrictedSecurityOptions = ['apparmor=unconfined', 'label=disable'];

export const redroidContainerProfileHostConfig = (
  profile: RedroidContainerProfile,
  host: RedroidContainerHost = { binderMajor: null },
): RedroidContainerProfileHostConfig => {
  if (profile === 'privileged') {
    return {
      hostConfig: { Privileged: true },
      securityOptions: [],
      optionalDevices: [],
    };
  }
  if (profile === 'unprivileged') {
    return {
      hostConfig: { Privileged: false },
      securityOptions: [],
      optionalDevices: [],
    };
  }
  if (profile === 'hardened') {
    if (host.binderMajor === null) throw new HardenedProfileUnavailableError();
    return {
      hostConfig: {
        Privileged: false,
        CapDrop: ['ALL'],
        // installd and netd request DAC_READ_SEARCH, and init stops a service whose capability is missing.
        CapAdd: [...restrictedCapabilities],
        // The host's sysfs without the cgroup, bpf, debugfs and tracefs mounts beneath it.
        Mounts: [
          {
            Type: 'bind',
            Source: '/sys',
            Target: '/sys',
            ReadOnly: false,
            // Docker API 1.40+; the dockerode types predate it.
            BindOptions: { NonRecursive: true } as unknown as NonNullable<
              MountSettings['BindOptions']
            >,
          },
        ],
        // The devices binderfs creates and loop devices; mapped devices get their own rules from the engine.
        DeviceCgroupRules: [
          `c ${host.binderMajor}:* rwm`,
          loopDeviceCgroupRule,
        ],
      },
      securityOptions: [
        ...restrictedSecurityOptions,
        // Docker's default filter, except that DAC_READ_SEARCH no longer allows open_by_handle_at.
        `seccomp=${JSON.stringify(hardenedSeccompProfile)}`,
      ],
      optionalDevices: [...restrictedOptionalDevices],
    };
  }
  return {
    hostConfig: {
      Privileged: false,
      CapDrop: ['ALL'],
      CapAdd: [...restrictedCapabilities],
      // Android's init writes to sysfs.
      Binds: ['/sys:/sys:rw'],
      // binderfs creates its devices at runtime.
      DeviceCgroupRules: ['c *:* rwm', loopDeviceCgroupRule],
    },
    // The engine's AppArmor profile blocks the mounts init does, and an SELinux label blocks its
    // devices and sysfs writes. --privileged turns both off too.
    securityOptions: [...restrictedSecurityOptions],
    optionalDevices: [...restrictedOptionalDevices],
  };
};

/** Whether a profile starts Android without --privileged but with what it needs to boot. */
export const isReducedProfile = (profile: RedroidContainerProfile) =>
  profile === 'restricted' || profile === 'hardened';

/**
 * Host devices a profile maps when the host has them. Android's ueventd creates nodes only for loop
 * devices added while it runs, so the ones the host already has are mapped.
 */
export const redroidContainerProfileOptionalDevices = (
  profile: RedroidContainerProfile,
  hostLoopDevices: readonly string[] = [],
): string[] =>
  isReducedProfile(profile)
    ? [
        ...restrictedOptionalDevices,
        ...hostLoopDevices.map((path) => `${path}:${path}:rwm`),
      ]
    : [];

/** The loop devices in a listing of the host's `/sys/block`. */
export const loopDevicesOf = (blockDevices: readonly string[]) =>
  blockDevices
    .map((name) => `/dev/${name}`)
    .filter((path) => loopDevicePath.test(path));

/**
 * How a stopped container's mapped loop devices differ from the host's. The engine cannot start a
 * container with a `missing` one, and Android may be handed an `unmapped` one it has no node for.
 */
export const loopDeviceDrift = (
  profile: RedroidContainerProfile,
  mapped: DockerDeviceMapping[],
  hostLoopDevices: readonly string[] | null,
): 'none' | 'missing' | 'unmapped' => {
  if (!isReducedProfile(profile) || hostLoopDevices === null) return 'none';
  const host = new Set(hostLoopDevices);
  const current = new Set(
    mapped
      .map((device) => device.PathOnHost)
      .filter((path) => loopDevicePath.test(path)),
  );
  if ([...current].some((path) => !host.has(path))) return 'missing';
  return [...host].some((path) => !current.has(path)) ? 'unmapped' : 'none';
};

/** The binder major in a `/proc/devices` listing, or null when binder is not registered. */
export const binderMajorOf = (procDevices: string) => {
  const characterDevices = procDevices.split(/\n\s*\n/)[0] ?? '';
  const line = characterDevices
    .split('\n')
    .map((entry) => entry.trim().split(/\s+/))
    .find(([, name]) => name === 'binder');
  const major = Number(line?.[0]);
  return Number.isInteger(major) && major > 0 ? major : null;
};

/** Records the profile, since engines report capabilities back differently. */
export const redroidContainerProfileLabel = 'com.rebroid.container-profile';

const recordedProfiles: readonly string[] = [
  'privileged',
  'restricted',
  'hardened',
  'unprivileged',
] satisfies RedroidContainerProfile[];

/** The profile an existing container was created with. */
export const redroidContainerProfileOf = (container: {
  Config?: { Labels?: Record<string, string> | null };
  HostConfig?: Pick<HostConfig, 'Privileged'>;
}): RedroidContainerProfile => {
  const recorded = container.Config?.Labels?.[redroidContainerProfileLabel];
  if (recorded && recordedProfiles.includes(recorded))
    return recorded as RedroidContainerProfile;
  // Created before profiles were recorded.
  return container.HostConfig?.Privileged === true
    ? 'privileged'
    : 'unprivileged';
};

// An engine may expand a directory such as /dev/dma_heap into the devices inside it.
const isProfileDevice = (
  profile: RedroidContainerProfile,
  pathOnHost: string,
) =>
  (isReducedProfile(profile) && loopDevicePath.test(pathOnHost)) ||
  redroidContainerProfileOptionalDevices(profile).some((device) => {
    const [path] = device.split(':');
    return pathOnHost === path || pathOnHost.startsWith(`${path}/`);
  });

/** Whether a container's devices match the configured ones, beside those its profile adds. */
export const runtimeDeviceMappingsMatch = (
  actual: DockerDeviceMapping[],
  {
    devices = [],
    optionalDevices = [],
    profile,
  }: {
    devices?: string[];
    optionalDevices?: string[];
    profile: RedroidContainerProfile;
  },
) => {
  const required = parseDockerDeviceMappings(devices);
  const requiredPaths = new Set(required.map((device) => device.PathOnHost));
  return dockerDeviceMappingsMatch(
    actual.filter(
      (device) =>
        requiredPaths.has(device.PathOnHost) ||
        !isProfileDevice(profile, device.PathOnHost),
    ),
    required,
    parseDockerDeviceMappings(optionalDevices),
  );
};
