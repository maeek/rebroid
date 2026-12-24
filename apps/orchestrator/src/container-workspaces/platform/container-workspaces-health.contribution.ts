import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  HEALTH_CONTRIBUTIONS,
  type HealthContributionRegistryPort,
} from '../../health/contracts/health-contribution-registry.port';
import type { ServiceHealthDto } from '../../health/dto/health-response.dto';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

const HEALTH_KEY = 'container-workspaces';

/** Reports whether workspaces can start. The engine and the stream relay report themselves. */
@Injectable()
export class ContainerWorkspacesHealthContribution
  implements OnModuleInit, OnModuleDestroy
{
  private unregister: (() => void) | undefined;

  constructor(
    @Inject(HEALTH_CONTRIBUTIONS)
    private readonly registry: HealthContributionRegistryPort,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly runtime: WorkspaceRuntimeService,
  ) {}

  onModuleInit() {
    this.unregister = this.registry.register({
      key: HEALTH_KEY,
      features: [CONTAINER_WORKSPACES_FEATURE],
      unavailableMessage: 'The state of the containers could not be read.',
      probe: async () => ({ [HEALTH_KEY]: await this.read() }),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  private async read(): Promise<ServiceHealthDto> {
    const running = await this.workspaces.countRunning();
    const ok = !this.runtime.firewallMissing;
    return {
      ok,
      status: ok ? 'healthy' : 'unhealthy',
      message: ok
        ? 'Containers can start.'
        : 'Containers cannot start because the firewall service is not available.',
      details: { name: 'Containers', running },
    };
  }
}
