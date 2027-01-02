import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AgentLinkError, type AgentStatus } from '@rebroid/agent-protocol';
import { WORKSPACES_SERVICE } from '@rebroid/core/container-workspaces/agent-operations';
import type { WorkspaceServerState } from '@rebroid/core/contracts/container-workspace-values';
import type {
  ContainerWorkspace as ContainerWorkspaceView,
  WorkspaceServers,
} from '@rebroid/core/contracts/container-workspaces';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { getErrorMessage } from '../../common/error-message';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../../docker/contracts/local-engine.port';
import { AGENTS_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import {
  problemOf,
  workspaceAgentUnavailable,
} from '../lifecycle/workspace-errors';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { AgentWorkspaceHost } from './agent-workspace-host';
import { removedWorkspaceHost } from './removed-workspace-host';
import type { RemoteWorkspaceHost, WorkspaceHost } from './workspace-host';

/** The name of the service that every agent with a container engine has. */
const engineService = 'engine';
/** How long a page or a start waits for what one agent says. */
export const agentReadMs = 5_000;

interface FollowedAgent {
  status: AgentStatus;
  host: AgentWorkspaceHost;
  stop(): void;
}

/**
 * The hosts that workspaces are on: Rebroid's own, and those of the agents. An
 * agent is followed also while containers are turned off, because one that
 * comes back may still run some.
 */
@Injectable()
export class WorkspaceHosts implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WorkspaceHosts.name);
  private readonly followed = new Map<string, FollowedAgent>();
  private readonly listeners = new Set<(hostId: string) => void>();
  private readonly resourcePrefix: string;
  private stops: (() => void)[] = [];

  constructor(
    config: ConfigService,
    private readonly features: FeatureFlagsService,
    private readonly local: WorkspaceRuntimeService,
    @Inject(LOCAL_ENGINE)
    private readonly localEngine: Pick<LocalEnginePort, 'isInstalled'>,
    @Inject(HOST_AGENTS)
    private readonly agents: Pick<
      HostAgentsPort,
      'consumer' | 'hosts' | 'localHostName' | 'subscribeHosts'
    >,
  ) {
    this.resourcePrefix = config.getOrThrow<string>(
      'app.docker.resourcePrefix',
    );
  }

  onApplicationBootstrap() {
    const follow = () => this.follow();
    this.stops = [
      this.features.subscribe(follow),
      this.agents.subscribeHosts(follow),
    ];
    this.follow();
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    for (const { stop } of this.followed.values()) stop();
    this.followed.clear();
  }

  /** Called with the host of an agent that came, left or changed. Returns what removes the listener. */
  subscribe(listener: (hostId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** What does the work on a host. Its calls fail while the host cannot be reached. */
  of(hostId: string): WorkspaceHost {
    return hostId === localHostId ? this.local : this.remote(hostId);
  }

  /** The same for the host of an agent. */
  remote(hostId: string): RemoteWorkspaceHost {
    const agent = this.followed.get(hostId);
    if (agent) return agent.host;
    return this.stateOf(hostId) === 'removed'
      ? removedWorkspaceHost
      : this.hostOf(hostId);
  }

  stateOf(hostId: string): WorkspaceServerState {
    if (hostId === localHostId)
      return this.localEngine.isInstalled() ? 'ready' : 'no-engine';
    // While agents are turned off none is known, and nothing says that one was deleted.
    if (!this.features.isEnabled(AGENTS_FEATURE)) return 'off';
    const record = this.agents.hosts().find(({ id }) => id === hostId);
    if (!record) return 'removed';
    if (!record.enabled) return 'off';
    const status = this.followed.get(hostId)?.status;
    if (status?.status !== 'connected') return 'away';
    const { services } = status.session;
    if (services.includes(WORKSPACES_SERVICE)) return 'ready';
    return services.includes(engineService) ? 'outdated' : 'no-engine';
  }

  /** Whether an administrator lets new workspaces start there. The agent may be away. */
  isOffered(hostId: string): boolean {
    return this.offered().includes(hostId);
  }

  /** Rebroid's own host, and those of the agents whose Docker is on. */
  offered(): string[] {
    return [
      localHostId,
      ...this.agents
        .hosts()
        .filter(({ enabled, docker }) => enabled && docker)
        .map(({ id }) => id),
    ];
  }

  /** The hosts whose agent answers now. */
  ready(): string[] {
    return [...this.followed.keys()].filter(
      (id) => this.stateOf(id) === 'ready',
    );
  }

  viewOf(hostId: string): ContainerWorkspaceView['server'] {
    return {
      id: hostId,
      name: this.nameOf(hostId),
      state: this.stateOf(hostId),
    };
  }

  /** Where a template can put its workspaces, for administrators. */
  async describe(): Promise<WorkspaceServers> {
    const ids = this.offered();
    return {
      servers: await Promise.all(
        ids.map(async (id) => {
          const server = {
            ...this.viewOf(id),
            problem: null,
            freeMemoryMb: null,
          };
          if (server.state !== 'ready') return server;
          try {
            const { freeMb } = await this.of(id).memory(
              AbortSignal.timeout(agentReadMs),
            );
            return { ...server, freeMemoryMb: freeMb };
          } catch (error) {
            return { ...server, problem: problemOf(error) };
          }
        }),
      ),
    };
  }

  private nameOf(hostId: string): string | null {
    if (hostId === localHostId) return this.agents.localHostName();
    return this.agents.hosts().find(({ id }) => id === hostId)?.name ?? null;
  }

  private hostOf(hostId: string) {
    return new AgentWorkspaceHost(
      hostId,
      () => {
        const status = this.followed.get(hostId)?.status;
        if (status?.status !== 'connected')
          throw workspaceAgentUnavailable(
            undefined,
            new AgentLinkError('not-connected'),
          );
        if (!status.session.services.includes(WORKSPACES_SERVICE))
          throw workspaceAgentUnavailable(
            'The agent of the server is too old for containers, or its server has no container engine.',
          );
        return status.session;
      },
      this.resourcePrefix,
    );
  }

  private follow() {
    const wanted = new Set(
      this.agents
        .hosts()
        .filter(({ enabled }) => enabled)
        .map(({ id }) => id),
    );
    for (const [id, { stop }] of this.followed) {
      if (wanted.has(id)) continue;
      this.followed.delete(id);
      stop();
      this.tell(id);
    }
    const access = this.agents.consumer('container-workspaces');
    for (const id of wanted) {
      if (this.followed.has(id)) continue;
      const agent: FollowedAgent = {
        status: { status: 'connecting' },
        host: this.hostOf(id),
        stop: () => undefined,
      };
      this.followed.set(id, agent);
      agent.stop = access.accept(id, (status) => {
        agent.status = status;
        this.tell(id);
      });
    }
  }

  private tell(hostId: string) {
    for (const listener of this.listeners) {
      try {
        listener(hostId);
      } catch (error) {
        this.logger.error(
          `A listener for the containers of host ${hostId} failed: ${getErrorMessage(error)}`,
        );
      }
    }
  }
}
