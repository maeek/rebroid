import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';
import {
  AGENTS_FEATURE,
  DOCKER_FEATURE,
} from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../contracts/local-engine.port';
import { engineService } from './docker-hosts.service';

/**
 * Docker can be used when this server has an engine or an agent serves one.
 * An agent that is away still counts, like an engine that is silent.
 */
@Injectable()
export class DockerFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private unregister: (() => void)[] = [];
  /** What the last check said about the agents. Undefined before the first. */
  private checkedAgents?: boolean;
  private checking = false;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(HOST_AGENTS) private readonly agents: HostAgentsPort,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
  ) {}

  onModuleInit() {
    this.unregister = [
      this.features.registerSupportProbe({
        features: [DOCKER_FEATURE],
        probe: () => this.support(),
      }),
      this.agents.subscribeHosts(() => void this.follow()),
    ];
  }

  onModuleDestroy() {
    for (const unregister of this.unregister) unregister();
  }

  async support(): Promise<FeatureSupport> {
    const local = await this.localEngine.support();
    const byAgent = this.isServedByAgent();
    this.checkedAgents = byAgent;
    if (local.status !== 'missing') return local;
    if (byAgent)
      return {
        status: 'available',
        message:
          'This server has no container engine. Docker is used through agents.',
        throughAgents: true,
      };
    return this.features.isEnabled(AGENTS_FEATURE)
      ? {
          ...local,
          message: `${local.message} Or add an agent on a server with Docker.`,
        }
      : local;
  }

  /** One that never connected may serve it, and is asked only once Docker is on. */
  private isServedByAgent() {
    return this.agents
      .hosts()
      .some(
        ({ enabled, docker, services }) =>
          enabled &&
          docker &&
          (services === null || services.includes(engineService)),
      );
  }

  /** The first agent with Docker turns it on at once, and not only at the next periodic check. */
  private async follow() {
    if (this.checking || this.checkedAgents === undefined) return;
    this.checking = true;
    try {
      // A check that was already running may have asked before the change.
      while (this.checkedAgents !== this.isServedByAgent())
        await this.features.refreshSupport();
    } finally {
      this.checking = false;
    }
  }
}
