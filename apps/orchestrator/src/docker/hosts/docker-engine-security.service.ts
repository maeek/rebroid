import { Inject, Injectable, Logger } from '@nestjs/common';
import { readHostKernel } from '@rebroid/engine-adapter';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import { getErrorMessage } from '../../common/error-message';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  DockerEngineSecurityPort,
  HostEngineSecurity,
} from '../contracts/docker-engine-security.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../contracts/docker-hosts.port';

/** The web gives up on the audit after 10 seconds, and the list of the hosts may already have taken six. */
const hostDeadlineMs = 3_000;

@Injectable()
export class DockerEngineSecurityService implements DockerEngineSecurityPort {
  private readonly logger = new Logger(DockerEngineSecurityService.name);

  constructor(
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    private readonly features: FeatureFlagsService,
  ) {}

  ownKernel() {
    return readHostKernel();
  }

  async otherHosts(): Promise<HostEngineSecurity[]> {
    if (!this.features.isEnabled(DOCKER_FEATURE)) return [];
    const hosts = await this.hosts.list();
    return Promise.all(
      hosts
        .filter(({ isLocal }) => !isLocal)
        .map(async ({ id, name }) => ({ id, name, ...(await this.read(id)) })),
    );
  }

  private async read(
    hostId: string,
  ): Promise<Pick<HostEngineSecurity, 'answers' | 'security'>> {
    try {
      const { system } = this.hosts.remote(hostId).ports;
      const security = await system.security(
        hostId,
        AbortSignal.timeout(hostDeadlineMs),
      );
      return { answers: true, security };
    } catch (error) {
      if (error instanceof EngineError && error.kind === 'unsupported')
        return { answers: true, security: null };
      this.logger.warn(
        `Could not read how the container engine of ${hostId} is set up: ${getErrorMessage(error)}`,
      );
      return { answers: false, security: null };
    }
  }
}
