import type { HostConfig } from 'dockerode';
import type { RedroidContainerProfile } from '../../config/redroid-container-profile';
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
];

// Mapped when the host has them, as --privileged would expose them.
const restrictedOptionalDevices = [
  '/dev/dma_heap:/dev/dma_heap:rwm', // MediaCodec, used by the scrcpy encoder
  '/dev/uinput:/dev/uinput:rwm',
  '/dev/fuse:/dev/fuse:rwm', // /sdcard
];

interface RedroidContainerProfileHostConfig {
  hostConfig: Pick<
    HostConfig,
    'Privileged' | 'CapAdd' | 'CapDrop' | 'Binds' | 'DeviceCgroupRules'
  >;
  securityOptions: string[];
  optionalDevices: string[];
}

export const redroidContainerProfileHostConfig = (
  profile: RedroidContainerProfile,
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
  return {
    hostConfig: {
      Privileged: false,
      CapDrop: ['ALL'],
      CapAdd: [...restrictedCapabilities],
      // Android's init writes to sysfs.
      Binds: ['/sys:/sys:rw'],
      // binderfs creates its devices at runtime.
      DeviceCgroupRules: ['c *:* rwm'],
    },
    // The engine's AppArmor profile blocks the mounts init does, and an SELinux label blocks its
    // devices and sysfs writes. --privileged turns both off too.
    securityOptions: ['apparmor=unconfined', 'label=disable'],
    optionalDevices: [...restrictedOptionalDevices],
  };
};

/** Records the profile, since engines report capabilities back differently. */
export const redroidContainerProfileLabel = 'com.rebroid.container-profile';

const recordedProfiles: readonly string[] = [
  'privileged',
  'restricted',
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
  redroidContainerProfileHostConfig(profile).optionalDevices.some((device) => {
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
