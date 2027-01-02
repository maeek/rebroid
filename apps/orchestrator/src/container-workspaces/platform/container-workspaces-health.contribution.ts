import type { ServiceHealth } from '@rebroid/core/contracts/diagnostics';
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
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { WorkspacePlacement } from '../hosts/workspace-placement.service';
import { networkOf, storedNetworkOf } from '../templates/template-settings';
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
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly placement: WorkspacePlacement,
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

  private async read(): Promise<ServiceHealth> {
    const running = await this.workspaces.countRunning();
    const blocked = await this.whatCannotStart();
    const ok = blocked === null;
    return {
      ok,
      status: ok ? 'healthy' : 'unhealthy',
      message: ok
        ? 'Containers can start.'
        : `${blocked} cannot start because the firewall service is not available.`,
      details: { name: 'Containers', running },
    };
  }

  /** Where the deployment opens the local network, only a template that limits or routes the traffic needs the firewall. */
  private async whatCannotStart() {
    if (this.placement.firewallMissing(null)) return 'Containers';
    const templates = await this.templates.list();
    const blocked = templates.some((template) => {
      const network = template.enabled ? storedNetworkOf(template) : null;
      return (
        network &&
        this.placement.firewallMissing(template.hostIds, networkOf({ network }))
      );
    });
    return blocked ? 'Some containers' : null;
  }
}
