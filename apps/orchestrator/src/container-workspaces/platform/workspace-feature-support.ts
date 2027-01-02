import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACES_SERVICE } from '@rebroid/core/container-workspaces/agent-operations';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../../docker/contracts/local-engine.port';
import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** Containers can run on the engine of this server, and through an agent on that of another. */
@Injectable()
export class WorkspaceFeatureSupport {
  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    @Inject(HOST_AGENTS)
    private readonly agents: Pick<HostAgentsPort, 'hosts'>,
  ) {}

  register() {
    this.features.registerSupportProbe({
      features: [CONTAINER_WORKSPACES_FEATURE],
      probe: () => this.support(),
    });
  }

  /** An agent that is away still counts, like an engine that is silent. */
  async support(): Promise<FeatureSupport> {
    const local = await this.localEngine.requirement();
    const isServedByAgent = this.agents
      .hosts()
      .some(
        ({ enabled, docker, services }) =>
          enabled && docker && services?.includes(WORKSPACES_SERVICE),
      );
    if (local.status !== 'missing' || !isServedByAgent) return local;
    return {
      status: 'available',
      message:
        'This server has no container engine. Containers run through agents.',
      throughAgents: true,
    };
  }
}
