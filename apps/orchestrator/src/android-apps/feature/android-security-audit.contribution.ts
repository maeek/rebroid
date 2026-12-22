import { Inject, Injectable } from '@nestjs/common';
import type { RedroidContainerProfile } from '../../config/redroid-container-profile';
import { RedroidRuntimeConfigService } from '../../config/redroid-runtime-config.service';
import { ANDROID_FEATURE } from '../../feature-flags/feature-flag.registry';
import {
  check,
  type SecurityAuditCheck,
  type SecurityAuditStatus,
} from '../../security-audit/contracts/security-audit-check';
import {
  SECURITY_AUDIT_CONTRIBUTIONS,
  type SecurityAuditContribution,
} from '../../security-audit/contracts/security-audit-contribution.port';
import { SettingsService } from '../../settings/settings.service';

export interface AndroidSecurityInput {
  containerProfile: RedroidContainerProfile;
  /** `CONTAINER_SECURITY_OPTS`, added to every Android container. */
  securityOptions: string[];
  cgroupnsMode: string;
  /** Required and optional device mappings from the deployment. */
  devices: string[];
  rendering: { mode: 'software' | 'host'; renderDevice: string | null };
}

/**
 * `restricted` still lets init mount devtmpfs and reach every host character device, and hands over
 * the host's cgroup, bpf, debugfs and tracefs mounts beneath /sys.
 */
const profileStatus: Record<RedroidContainerProfile, SecurityAuditStatus> = {
  privileged: 'attention',
  restricted: 'review',
  hardened: 'in_place',
  unprivileged: 'in_place',
};

const containerProfile = ({ containerProfile }: AndroidSecurityInput) =>
  check('container_profile', profileStatus[containerProfile], containerProfile);

const optionKey = (option: string) =>
  option.trim().toLowerCase().replace(':', '=');

/** Options that remove a protection the restricted profile relies on. */
const weakeningOptions = new Set([
  'seccomp=unconfined',
  'systempaths=unconfined',
]);

const containerSecurityOptions = ({
  securityOptions,
}: AndroidSecurityInput) => {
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

const deviceMappings = ({ devices }: AndroidSecurityInput) => {
  const paths = [...new Set(devices.map(devicePathOf).filter(Boolean))];
  const dangerous = paths.filter((path) => dangerousDevice.test(path));
  if (dangerous.length > 0)
    return check('device_mappings', 'attention', dangerous.join(', '));
  const unexpected = paths.filter((path) => !expectedDevice.test(path));
  if (unexpected.length > 0)
    return check('device_mappings', 'review', unexpected.join(', '));
  return check('device_mappings', 'in_place', paths.join(', ') || null);
};

const cgroupNamespace = ({ cgroupnsMode }: AndroidSecurityInput) => {
  const mode = cgroupnsMode.trim().toLowerCase() || 'private';
  return check(
    'cgroup_namespace',
    mode === 'host' ? 'attention' : 'in_place',
    mode,
  );
};

const hostGpu = ({ rendering }: AndroidSecurityInput) =>
  rendering.mode === 'host'
    ? check('host_gpu', 'review', rendering.renderDevice)
    : check('host_gpu', 'in_place', 'software');

export const androidSecurityChecks = (
  input: AndroidSecurityInput,
): SecurityAuditCheck[] => [
  containerProfile(input),
  containerSecurityOptions(input),
  deviceMappings(input),
  cgroupNamespace(input),
  hostGpu(input),
];

/** How Android containers are configured. It reads settings only, never the engine. */
@Injectable()
export class AndroidSecurityAuditContribution implements SecurityAuditContribution {
  readonly feature = ANDROID_FEATURE;

  constructor(
    private readonly config: RedroidRuntimeConfigService,
    private readonly settings: SettingsService,
    @Inject(SECURITY_AUDIT_CONTRIBUTIONS)
    contributions: SecurityAuditContribution[],
  ) {
    contributions.push(this);
  }

  async checks() {
    const [rendering, containerSecurity] = await Promise.all([
      this.settings.readAndroidRendering(),
      this.settings.readAndroidContainerSecurity(),
    ]);
    return androidSecurityChecks({
      // The legacy REDROID_PRIVILEGED=false overrides the saved profile.
      containerProfile:
        this.config.containerProfile === 'unprivileged'
          ? 'unprivileged'
          : containerSecurity.profile,
      securityOptions: this.config.securityOptions,
      cgroupnsMode: containerSecurity.cgroupnsMode,
      devices: [...this.config.devices, ...this.config.optionalDevices],
      rendering,
    });
  }
}
