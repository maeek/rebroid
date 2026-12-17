import type { RedroidContainerProfile } from '../config/redroid-container-profile';

/**
 * `attention`: a known weakness is present. `review`: depends on the deployment and cannot be
 * verified here. `in_place`: the measure was detected. `unknown`: the value could not be read.
 * No status claims that a deployment is secure.
 */
export const securityAuditStatuses = [
  'attention',
  'review',
  'in_place',
  'unknown',
] as const;
export type SecurityAuditStatus = (typeof securityAuditStatuses)[number];

export const securityAuditCheckIds = [
  'container_profile',
  'container_security_options',
  'device_mappings',
  'cgroup_namespace',
  'cgroup_version',
  'engine_seccomp',
  'user_namespaces',
  'unprivileged_bpf',
  'host_virtualization',
  'host_gpu',
  'kernel_updates',
] as const;
export type SecurityAuditCheckId = (typeof securityAuditCheckIds)[number];

export interface SecurityAuditCheck {
  id: SecurityAuditCheckId;
  status: SecurityAuditStatus;
  /** The raw value the status is based on, such as a profile name or a sysctl value. */
  observed: string | null;
}

export interface SecurityAuditInput {
  containerProfile: RedroidContainerProfile;
  /** `CONTAINER_SECURITY_OPTS`, added to every Android container. */
  securityOptions: string[];
  cgroupnsMode: string;
  /** Required and optional device mappings from the deployment. */
  devices: string[];
  rendering: { mode: 'software' | 'host'; renderDevice: string | null };
  /** Null when the engine could not be reached. */
  engine: {
    securityOptions: string[];
    cgroupVersion: string | null;
    kernelVersion: string | null;
  } | null;
  /** What the orchestrator reads from its own kernel; only meaningful when it is the engine's. */
  host: {
    sameKernel: boolean;
    unprivilegedBpfDisabled: number | null;
    hypervisor: boolean | null;
  };
}

const check = (
  id: SecurityAuditCheckId,
  status: SecurityAuditStatus,
  observed: string | null = null,
): SecurityAuditCheck => ({ id, status, observed });

/**
 * `restricted` still lets init mount devtmpfs and reach every host character device, and hands over
 * the host's cgroup, bpf, debugfs and tracefs mounts beneath /sys.
 */
const profileStatus: Record<
  SecurityAuditInput['containerProfile'],
  SecurityAuditStatus
> = {
  privileged: 'attention',
  restricted: 'review',
  hardened: 'in_place',
  unprivileged: 'in_place',
};

const containerProfile = ({ containerProfile }: SecurityAuditInput) =>
  check('container_profile', profileStatus[containerProfile], containerProfile);

const optionKey = (option: string) =>
  option.trim().toLowerCase().replace(':', '=');

/** Options that remove a protection the restricted profile relies on. */
const weakeningOptions = new Set([
  'seccomp=unconfined',
  'systempaths=unconfined',
]);

const containerSecurityOptions = ({ securityOptions }: SecurityAuditInput) => {
  const weakening = securityOptions.filter((option) =>
    weakeningOptions.has(optionKey(option)),
  );
  return check(
    'container_security_options',
    weakening.length > 0 ? 'attention' : 'in_place',
    weakening.length > 0 ? weakening.join(', ') : null,
  );
};

const devicePathOf = (mapping: string) => mapping.split(':')[0]?.trim() ?? '';

/** Host memory, kernel log, raw disks and the GPU's display node. */
const dangerousDevice =
  /^\/dev\/(mem|kmem|port|kmsg|sd[a-z]|nvme|vd[a-z]|xvd[a-z]|hd[a-z]|mmcblk|loop|dm-|mapper\/|disk\/|md\d|sr\d|dri\/card|vfio)/;
/** Devices Android or ReDroid uses for binder, memory, input, storage and rendering. */
const expectedDevice =
  /^\/dev\/(ashmem|binder|hwbinder|vndbinder|binderfs|dma_heap|uinput|fuse|dri\/renderD\d+$)/;

const deviceMappings = ({ devices }: SecurityAuditInput) => {
  const paths = [...new Set(devices.map(devicePathOf).filter(Boolean))];
  const dangerous = paths.filter((path) => dangerousDevice.test(path));
  if (dangerous.length > 0)
    return check('device_mappings', 'attention', dangerous.join(', '));
  const unexpected = paths.filter((path) => !expectedDevice.test(path));
  if (unexpected.length > 0)
    return check('device_mappings', 'review', unexpected.join(', '));
  return check('device_mappings', 'in_place', paths.join(', ') || null);
};

const cgroupNamespace = ({ cgroupnsMode }: SecurityAuditInput) => {
  const mode = cgroupnsMode.trim().toLowerCase() || 'private';
  return check(
    'cgroup_namespace',
    mode === 'host' ? 'attention' : 'in_place',
    mode,
  );
};

const cgroupVersion = ({ engine }: SecurityAuditInput) => {
  const version = engine?.cgroupVersion?.trim() || null;
  if (!version) return check('cgroup_version', 'unknown');
  return check(
    'cgroup_version',
    version === '1' ? 'attention' : 'in_place',
    version,
  );
};

const engineOption = (engine: SecurityAuditInput['engine'], name: string) =>
  engine?.securityOptions.find((option) =>
    option
      .split(',')
      .some((part) => part.trim().toLowerCase() === `name=${name}`),
  ) ?? null;

const engineSeccomp = ({ engine }: SecurityAuditInput) => {
  if (!engine) return check('engine_seccomp', 'unknown');
  const option = engineOption(engine, 'seccomp');
  if (!option) return check('engine_seccomp', 'attention');
  return check(
    'engine_seccomp',
    option.toLowerCase().includes('profile=unconfined')
      ? 'attention'
      : 'in_place',
    option,
  );
};

const userNamespaces = ({ engine }: SecurityAuditInput) => {
  if (!engine) return check('user_namespaces', 'unknown');
  const option = engineOption(engine, 'userns');
  return check('user_namespaces', option ? 'in_place' : 'review', option);
};

const unprivilegedBpf = ({ host }: SecurityAuditInput) => {
  const value = host.unprivilegedBpfDisabled;
  if (!host.sameKernel || value === null)
    return check('unprivileged_bpf', 'unknown');
  return check(
    'unprivileged_bpf',
    value === 0 ? 'attention' : 'in_place',
    String(value),
  );
};

const hostVirtualization = ({ host }: SecurityAuditInput) => {
  if (!host.sameKernel || host.hypervisor === null)
    return check('host_virtualization', 'unknown');
  return check('host_virtualization', host.hypervisor ? 'in_place' : 'review');
};

const hostGpu = ({ rendering }: SecurityAuditInput) =>
  rendering.mode === 'host'
    ? check('host_gpu', 'review', rendering.renderDevice)
    : check('host_gpu', 'in_place', 'software');

const kernelUpdates = ({ engine }: SecurityAuditInput) =>
  check('kernel_updates', 'review', engine?.kernelVersion?.trim() || null);

const statusOrder: Record<SecurityAuditStatus, number> = {
  attention: 0,
  review: 1,
  unknown: 2,
  in_place: 3,
};

/** Runs every check, most urgent first; checks with the same status keep their listed order. */
export const runSecurityAuditChecks = (
  input: SecurityAuditInput,
): SecurityAuditCheck[] =>
  [
    containerProfile,
    containerSecurityOptions,
    deviceMappings,
    cgroupNamespace,
    cgroupVersion,
    engineSeccomp,
    userNamespaces,
    unprivilegedBpf,
    hostVirtualization,
    hostGpu,
    kernelUpdates,
  ]
    .map((run) => run(input))
    .sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);
