import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  AgentLinkError,
  type AgentStatus,
  calledOperation,
  OperationFailedError,
} from '@rebroid/agent-protocol';
import { localHostId } from '@rebroid/core/contracts/host-values';
import type { RemoteDesktopHostState } from '@rebroid/core/contracts/remote-desktop-values';
import type {
  RemoteDesktop as RemoteDesktopView,
  RemoteDesktopHost,
} from '@rebroid/core/contracts/remote-desktops';
import {
  REMOTE_SERVICE,
  remoteServiceOperations,
  remoteTargetErrorSchema,
} from '@rebroid/core/relay/agent-operations';
import type { Duplex } from 'node:stream';
import { ConsoleFailure } from '../../console-sessions/console-failure';
import { remoteFailureOf } from '../../console-sessions/remote-failure';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { ZONES, type ZonesPort } from '../../zones/contracts/zones.port';
import {
  remoteDesktopHostUnavailable,
  remoteDesktopUnavailable,
} from '../desktops/remote-desktop-errors';
import type { RemoteEndpoint } from '../persistence/remote-desktop.entity';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';

/** Half of the streams that one agent serves at a time, so that its machines and containers keep the rest. */
const maxPerAgent = 32;

/** What a failed connection tells the browser: why, and never which address a name has. */
const relayFailureOf = (error: unknown): unknown =>
  (error instanceof StreamRelayError ? remoteFailureOf(error) : null) ?? error;

const agentFailureOf = (error: unknown): ConsoleFailure => {
  if (error instanceof AgentLinkError)
    return new ConsoleFailure(
      error.kind === 'timeout' ? 'remote_timed_out' : 'agent_unavailable',
    );
  const failure =
    error instanceof OperationFailedError
      ? remoteTargetErrorSchema.safeParse(error.wire).data
      : undefined;
  if (failure?.code === 'not_on_host_network')
    return new ConsoleFailure('agent_unavailable');
  const known =
    failure &&
    remoteFailureOf({
      code: failure.code,
      problem: failure.problem ?? undefined,
    });
  return known ?? new ConsoleFailure('remote_target_unreachable');
};

interface FollowedAgent {
  status: AgentStatus;
  open: number;
  stop(): void;
}

/**
 * Where remote desktops connect from: Rebroid's own host, through the stream
 * relay, and the hosts of the agents where an administrator turned it on. The
 * address of a remote desktop is good from its host only, so nothing is ever
 * tried from another one.
 */
@Injectable()
export class RemoteHostsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly followed = new Map<string, FollowedAgent>();
  private readonly closedListeners = new Set<(hostId: string) => void>();
  private stops: (() => void)[] = [];

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(HOST_AGENTS)
    private readonly agents: Pick<
      HostAgentsPort,
      'consumer' | 'hosts' | 'localHostName' | 'subscribeHosts'
    >,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed' | 'openRemote'>,
    @Inject(ZONES)
    private readonly zones: Pick<ZonesPort, 'assertMayUse' | 'mayUse'>,
  ) {}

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

  /** Whether this deployment has the stream relay, through which its own host connects. */
  get hasRelay(): boolean {
    return this.relay.installed;
  }

  /** Called with a host that nothing may connect from any more. Returns a function that stops it. */
  onClosed(listener: (hostId: string) => void): () => void {
    this.closedListeners.add(listener);
    return () => this.closedListeners.delete(listener);
  }

  /** The hosts that an administrator opened for the caller. */
  list(caller: Caller): RemoteDesktopHost[] {
    const ids = [
      ...(this.relay.installed ? [localHostId] : []),
      ...this.agents
        .hosts()
        .filter(({ enabled, remoteDesktops }) => enabled && remoteDesktops)
        .map(({ id }) => id),
    ];
    return ids
      .filter((id) => this.zones.mayUse(caller, id))
      .map((id) => ({
        id,
        name: this.nameOf(id),
        state: this.stateOf(id),
      }));
  }

  viewOf(caller: Caller, hostId: string): RemoteDesktopView['connectsFrom'] {
    return {
      hostId,
      name: this.nameOf(hostId),
      state: this.zones.mayUse(caller, hostId)
        ? this.stateOf(hostId)
        : 'not-allowed',
    };
  }

  /**
   * Throws unless the caller may save an address that is reached from this
   * host. Its agent may be away.
   */
  assertOffered(caller: Caller, hostId: string) {
    this.zones.assertMayUse(caller, hostId);
    if (hostId !== localHostId && this.stateOf(hostId) === 'off')
      throw remoteDesktopHostUnavailable('off');
  }

  /**
   * Throws unless the caller can connect from this host now. Every connection
   * asks, because each is a new way into the network of the host.
   */
  assertReady(caller: Caller, hostId: string) {
    this.zones.assertMayUse(caller, hostId);
    const state = this.stateOf(hostId);
    if (state === 'ready') return;
    throw hostId === localHostId
      ? remoteDesktopUnavailable()
      : remoteDesktopHostUnavailable(state);
  }

  /** Connects to a computer from its host. Fails with a `ConsoleFailure` when it is known why. */
  async open(
    { hostId, protocol, host, port }: RemoteEndpoint,
    signal: AbortSignal,
  ): Promise<Duplex> {
    if (hostId !== localHostId)
      return this.openFromAgent(hostId, host, port, signal);
    try {
      return await this.relay.openRemote(host, port, signal, protocol);
    } catch (error) {
      throw relayFailureOf(error);
    }
  }

  private async openFromAgent(
    hostId: string,
    host: string,
    port: number,
    signal: AbortSignal,
  ): Promise<Duplex> {
    const agent = this.followed.get(hostId);
    if (!agent) throw new ConsoleFailure('agent_unavailable');
    if (agent.open >= maxPerAgent) throw new ConsoleFailure('limit');
    agent.open += 1;
    const release = () => {
      agent.open -= 1;
    };
    try {
      const name = 'remote.connect';
      const { stream } = (await calledOperation({
        name,
        spec: remoteServiceOperations[name],
        sessionOf: () => {
          if (agent.status.status !== 'connected')
            throw new ConsoleFailure('agent_unavailable');
          return agent.status.session;
        },
        claim: () => undefined,
        errorOf: agentFailureOf,
      })(hostId, host, port, signal)) as { stream: Duplex };
      stream.once('close', release);
      return stream;
    } catch (error) {
      release();
      throw error;
    }
  }

  private stateOf(
    hostId: string,
  ): Exclude<RemoteDesktopHostState, 'not-allowed'> {
    if (hostId === localHostId) return this.relay.installed ? 'ready' : 'off';
    const agent = this.followed.get(hostId);
    if (!agent) return 'off';
    if (agent.status.status !== 'connected') return 'away';
    return agent.status.session.services.includes(REMOTE_SERVICE)
      ? 'ready'
      : 'outdated';
  }

  private nameOf(hostId: string): string | null {
    if (hostId === localHostId) return this.agents.localHostName();
    return this.agents.hosts().find(({ id }) => id === hostId)?.name ?? null;
  }

  /** Follows the agents that remote desktops may connect from. */
  private follow() {
    const isOn = this.features.isEnabled(REMOTE_DESKTOPS_FEATURE);
    const wanted = new Set(
      this.agents
        .hosts()
        .filter(
          ({ enabled, remoteDesktops }) => isOn && enabled && remoteDesktops,
        )
        .map(({ id }) => id),
    );
    for (const [id, { stop }] of this.followed) {
      if (wanted.has(id)) continue;
      this.followed.delete(id);
      stop();
      for (const listener of this.closedListeners) listener(id);
    }
    const access = this.agents.consumer('remote-desktops');
    for (const id of wanted) {
      if (this.followed.has(id)) continue;
      const agent: FollowedAgent = {
        status: { status: 'connecting' },
        open: 0,
        stop: () => undefined,
      };
      this.followed.set(id, agent);
      agent.stop = access.accept(id, (status) => {
        agent.status = status;
      });
    }
  }
}
