import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../common/error-message';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../docker/contracts/docker-resource-runtime.port';
import { readEngine } from '../docker/contracts/engine-read';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  SECURITY_AUDIT_CONTRIBUTIONS,
  type SecurityAuditContribution,
} from './contracts/security-audit-contribution.port';
import { HostKernelProbe } from './host-kernel-probe';
import {
  engineAndHostChecks,
  sortSecurityAuditChecks,
} from './security-audit-checks';

@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger(SecurityAuditService.name);

  constructor(
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly docker: DockerResourceRuntimePort,
    private readonly hostKernel: HostKernelProbe,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    private readonly features: FeatureFlagsService,
    @Inject(SECURITY_AUDIT_CONTRIBUTIONS)
    private readonly contributions: SecurityAuditContribution[],
  ) {}

  async run() {
    const [engineAndHost, ...contributed] = await Promise.all([
      this.engineAndHost(),
      ...this.contributions
        .filter(({ feature }) => this.features.isEnabled(feature))
        .map((contribution) => contribution.checks()),
    ]);
    return {
      checkedAt: new Date().toISOString(),
      checks: sortSecurityAuditChecks([
        ...engineAndHost,
        ...contributed.flat(),
      ]),
    };
  }

  private async engineAndHost() {
    const [read, host] = await Promise.all([
      readEngine(this.localEngine, () =>
        this.docker.engineSummary().catch((error: unknown) => {
          this.logger.warn(
            `Security audit could not read the container engine: ${getErrorMessage(error)}`,
          );
          return null;
        }),
      ),
      this.hostKernel.read(),
    ]);
    const engine =
      read.unavailable === 'feature_unsupported'
        ? undefined
        : (read.data ?? null);
    const kernelVersion = engine?.kernelVersion?.trim() || null;
    return engineAndHostChecks({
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
    });
  }
}
