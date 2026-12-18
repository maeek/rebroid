import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getErrorMessage } from '../common/error-message';
import { RedroidRuntimeConfigService } from '../config/redroid-runtime-config.service';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../docker/contracts/docker-resource-runtime.port';
import { VIRTUAL_MACHINES_FEATURE } from '../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../libvirt/contracts/libvirt-hosts.port';
import { SettingsService } from '../settings/settings.service';
import { HostKernelProbe } from './host-kernel-probe';
import {
  runSecurityAuditChecks,
  type VirtualMachinesAuditInput,
} from './security-audit-checks';

@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger(SecurityAuditService.name);

  constructor(
    private readonly config: RedroidRuntimeConfigService,
    private readonly settings: SettingsService,
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly docker: DockerResourceRuntimePort,
    private readonly hostKernel: HostKernelProbe,
    private readonly features: FeatureFlagsService,
    @Inject(LIBVIRT_HOSTS) private readonly libvirtHosts: LibvirtHostsPort,
    private readonly appConfig: ConfigService,
  ) {}

  private virtualMachines(): VirtualMachinesAuditInput | null {
    if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)) return null;
    const console = this.appConfig.getOrThrow<
      VirtualMachinesAuditInput['console']
    >('app.virtualMachines.console');
    const remoteHosts = this.libvirtHosts.list().flatMap((host) =>
      host.remote
        ? [
            {
              username: host.remote.username,
              pinned: host.remote.pinnedFingerprint !== null,
              keyChanged: host.state.state === 'host-key-changed',
              keyUnavailable:
                'reason' in host.state &&
                host.state.reason?.code === 'key_unavailable',
            },
          ]
        : [],
    );
    return { remoteHosts, console };
  }

  async run() {
    const [engine, rendering, containerSecurity, host] = await Promise.all([
      this.docker.engineSummary().catch((error: unknown) => {
        this.logger.warn(
          `Security audit could not read the container engine: ${getErrorMessage(error)}`,
        );
        return null;
      }),
      this.settings.readAndroidRendering(),
      this.settings.readAndroidContainerSecurity(),
      this.hostKernel.read(),
    ]);
    const kernelVersion = engine?.kernelVersion?.trim() || null;
    const checks = runSecurityAuditChecks({
      // The legacy REDROID_PRIVILEGED=false overrides the saved profile.
      containerProfile:
        this.config.containerProfile === 'unprivileged'
          ? 'unprivileged'
          : containerSecurity.profile,
      securityOptions: this.config.securityOptions,
      cgroupnsMode: containerSecurity.cgroupnsMode,
      devices: [...this.config.devices, ...this.config.optionalDevices],
      rendering,
      engine: engine && {
        securityOptions: engine.securityOptions,
        cgroupVersion: engine.cgroupVersion?.trim() || null,
        kernelVersion,
      },
      host: {
        sameKernel:
          kernelVersion !== null && kernelVersion === host.kernelRelease,
        unprivilegedBpfDisabled: host.unprivilegedBpfDisabled,
        hypervisor: host.hypervisor,
      },
      virtualMachines: this.virtualMachines(),
    });
    return { checkedAt: new Date().toISOString(), checks };
  }
}
