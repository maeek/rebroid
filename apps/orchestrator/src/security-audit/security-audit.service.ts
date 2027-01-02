import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SecurityAuditHost } from '@rebroid/core/contracts/security-audit';
import { getErrorMessage } from '../common/error-message';
import {
  DOCKER_ENGINE_SECURITY,
  type DockerEngineSecurityPort,
  type HostKernel,
} from '../docker/contracts/docker-engine-security.port';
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
import {
  engineAndHostChecks,
  type SecurityAuditInput,
  sortSecurityAuditChecks,
} from './security-audit-checks';

const inputOf = (
  engine:
    | {
        securityOptions: string[];
        cgroupVersion?: string | null;
        kernelVersion?: string | null;
      }
    | null
    | undefined,
  kernel: HostKernel | null,
): SecurityAuditInput => {
  const kernelVersion = engine?.kernelVersion?.trim() || null;
  return {
    engine: engine && {
      securityOptions: engine.securityOptions,
      cgroupVersion: engine.cgroupVersion?.trim() || null,
      kernelVersion,
    },
    host: {
      sameKernel: kernelVersion !== null && kernelVersion === kernel?.release,
      unprivilegedBpfDisabled: kernel?.unprivilegedBpfDisabled ?? null,
      hypervisor: kernel?.hypervisor ?? null,
    },
  };
};

@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger(SecurityAuditService.name);

  constructor(
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly docker: DockerResourceRuntimePort,
    @Inject(DOCKER_ENGINE_SECURITY)
    private readonly engines: DockerEngineSecurityPort,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    private readonly features: FeatureFlagsService,
    @Inject(SECURITY_AUDIT_CONTRIBUTIONS)
    private readonly contributions: SecurityAuditContribution[],
  ) {}

  async run() {
    const [hosts, engineAndHost, ...contributed] = await Promise.all([
      this.otherHosts(),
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
      hosts,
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
      this.engines.ownKernel(),
    ]);
    return engineAndHostChecks(
      inputOf(
        read.unavailable === 'feature_unsupported'
          ? undefined
          : (read.data ?? null),
        host,
      ),
    );
  }

  private async otherHosts(): Promise<SecurityAuditHost[]> {
    const hosts = await this.engines.otherHosts();
    return hosts.map(({ id, name, answers, security }) => ({
      id,
      name,
      checks: answers
        ? sortSecurityAuditChecks(
            engineAndHostChecks(inputOf(security, security?.kernel ?? null)),
          )
        : null,
    }));
  }
}
