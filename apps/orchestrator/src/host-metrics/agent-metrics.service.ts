import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  AgentLinkError,
  calledOperation,
  type AgentSession,
  type AgentStatus,
} from '@rebroid/agent-protocol';
import {
  defaultMetricSampleSeconds,
  type MetricRange,
} from '@rebroid/core/contracts/metric-values';
import type {
  ContainerMetrics,
  ContainerUsageNow,
  HostMetrics,
  MachineMetrics,
  MetricSettings,
  MetricSettingsState,
} from '@rebroid/core/contracts/metrics';
import {
  HOST_SERVICE,
  hostServiceOperations,
  type HostServiceOperation,
} from '@rebroid/core/host-metrics/agent-operations';
import { historyWindow } from '@rebroid/core/metric-history/history-window';
import { machineMetricColumns } from '@rebroid/core/metric-history/machine-usage';
import { hostMetricColumns } from '@rebroid/core/host-metrics/host-usage';
import type { z } from 'zod';
import { RequestRejectedError } from '../common/errors/request-rejected.error';
import {
  DOCKER_FEATURE,
  VIRTUAL_MACHINES_FEATURE,
} from '../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../host-agents/contracts/host-agents.port';
import type { AgentMetricsPort } from './contracts/agent-metrics.port';

interface FollowedHost {
  status: AgentStatus;
  /** Since when no agent has been linked, as far as this process knows. */
  awaySince: Date | null;
  /** What its agent answered to the settings it was told last. */
  configured?: { settings: MetricSettings; failure?: 'outdated' | 'failed' };
  stop(): void;
}

type ResultOf<Name extends HostServiceOperation> = z.output<
  (typeof hostServiceOperations)[Name]['result']
>;

/**
 * Asks the agents what their hosts use and used. An agent measures its host by
 * itself and keeps the history there, so nothing of it is stored here, and it
 * cannot be read while the agent is away.
 */
@Injectable()
export class AgentMetricsService
  implements AgentMetricsPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly followed = new Map<string, FollowedHost>();
  private stops: (() => void)[] = [];
  /** Undefined until an administrator chose something. */
  private settings: MetricSettings | undefined;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(HOST_AGENTS) private readonly agents: HostAgentsPort,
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

  async hostMetrics(hostId: string, range: MetricRange): Promise<HostMetrics> {
    const state = this.stateOf(hostId);
    if (state !== 'serving') return withoutHostHistory(state, range);
    try {
      return await this.ask('host.metrics', hostId, range);
    } catch (error) {
      // It left while it was asked.
      if (this.stateOf(hostId) === 'away')
        return withoutHostHistory('away', range);
      throw error;
    }
  }

  async containerUsage(hostId: string): Promise<ContainerUsageNow[]> {
    if (this.stateOf(hostId) !== 'serving') return [];
    return this.ask('host.containerUsage', hostId).catch(() => []);
  }

  async containerMetrics(
    hostId: string,
    name: string,
    range: MetricRange,
  ): Promise<ContainerMetrics> {
    return this.ask('host.containerMetrics', hostId, name, range);
  }

  async machineMetrics(
    hostId: string,
    uuid: string,
    range: MetricRange,
  ): Promise<MachineMetrics> {
    const state = this.stateOf(hostId);
    if (state !== 'serving') return withoutMachineHistory(state, range);
    try {
      return await this.ask('host.machineMetrics', hostId, uuid, range);
    } catch (error) {
      if (this.stateOf(hostId) === 'away')
        return withoutMachineHistory('away', range);
      if (isOutdated(error)) return withoutMachineHistory('unsupported', range);
      throw error;
    }
  }

  /** Tells every agent how to measure: now, and those that are away when they are back. */
  async configure(settings: MetricSettings): Promise<void> {
    this.settings = settings;
    await Promise.all([...this.followed.keys()].map((id) => this.tell(id)));
  }

  /** The hosts that do not measure as an administrator chose. */
  hostsBehind(): MetricSettingsState['hostsBehind'] {
    if (!this.settings) return [];
    return this.agents.hosts().flatMap(({ id, name }) => {
      const host = this.followed.get(id);
      if (!host) return [];
      const reason = this.reasonBehind(id, host);
      return reason ? [{ id, name, reason }] : [];
    });
  }

  private reasonBehind(hostId: string, { configured }: FollowedHost) {
    const state = this.stateOf(hostId);
    if (state === 'away') return 'away';
    if (state === 'unsupported') return 'outdated';
    // Undefined also while the agent is being told.
    return configured?.settings === this.settings
      ? configured?.failure
      : undefined;
  }

  /** The settings are the whole choice, so an agent can be told the same twice. */
  private async tell(hostId: string): Promise<void> {
    const { settings } = this;
    const host = this.followed.get(hostId);
    if (!settings || !host || this.stateOf(hostId) !== 'serving') return;
    try {
      await this.ask('host.configureMetrics', hostId, settings);
      host.configured = { settings };
    } catch (error) {
      host.configured = {
        settings,
        failure: isOutdated(error) ? 'outdated' : 'failed',
      };
    }
  }

  isFollowed(hostId: string): boolean {
    return this.followed.has(hostId);
  }

  /** Null while its agent is connected, and for a host that none was set up on. */
  awaySince(hostId: string): Date | null {
    return this.followed.get(hostId)?.awaySince ?? null;
  }

  private stateOf(hostId: string): 'serving' | 'away' | 'unsupported' {
    // A host over SSH has no agent.
    if (!this.agents.hosts().some(({ id }) => id === hostId))
      return 'unsupported';
    const status = this.followed.get(hostId)?.status;
    if (status?.status !== 'connected') return 'away';
    return status.session.services.includes(HOST_SERVICE)
      ? 'serving'
      : 'unsupported';
  }

  private async ask<Name extends HostServiceOperation>(
    name: Name,
    hostId: string,
    ...args: unknown[]
  ): Promise<ResultOf<Name>> {
    return (await calledOperation({
      name,
      spec: hostServiceOperations[name],
      sessionOf: () => this.sessionOf(hostId),
      // It names no host: whose answer it is, the connection says.
      claim: () => undefined,
      errorOf: (error) =>
        new RequestRejectedError(
          'unavailable',
          error instanceof AgentLinkError
            ? 'The agent of this host did not answer.'
            : 'The agent of this host could not read its measurements.',
          undefined,
          { cause: error },
        ),
    })(hostId, ...args)) as ResultOf<Name>;
  }

  private sessionOf(hostId: string): AgentSession {
    const status = this.followed.get(hostId)?.status;
    if (this.stateOf(hostId) === 'unsupported')
      throw new RequestRejectedError(
        'unavailable',
        'The agent of this host is too old to report its resources. Update it.',
      );
    if (status?.status !== 'connected')
      throw new RequestRejectedError(
        'unavailable',
        'This host is not connected.',
      );
    return status.session;
  }

  /** Follows the agents while something uses their hosts. */
  private follow() {
    const isUsed = ([DOCKER_FEATURE, VIRTUAL_MACHINES_FEATURE] as const).some(
      (feature) => this.features.isEnabled(feature),
    );
    const wanted = new Set(
      this.agents
        .hosts()
        .filter(({ enabled }) => isUsed && enabled)
        .map(({ id }) => id),
    );
    for (const [id, { stop }] of this.followed) {
      if (wanted.has(id)) continue;
      this.followed.delete(id);
      stop();
    }
    const access = this.agents.consumer('host-metrics');
    for (const id of wanted) {
      if (this.followed.has(id)) continue;
      const host: FollowedHost = {
        status: { status: 'connecting' },
        awaySince: new Date(),
        stop: () => undefined,
      };
      this.followed.set(id, host);
      host.stop = access.accept(id, (status) => {
        host.status = status;
        host.awaySince = isAway(status) ? (host.awaySince ?? new Date()) : null;
        if (status.status === 'connected') void this.tell(id);
      });
    }
  }
}

/** An agent that was refused or never set up is not one that went away. */
const isAway = ({ status }: AgentStatus) =>
  status === 'connecting' || status === 'disconnected';

/** Whether an agent did not know the operation it was asked for. */
const isOutdated = (error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined;
  return cause instanceof AgentLinkError && cause.kind === 'unsupported';
};

const withoutHistory = <Column extends string>(
  state: 'away' | 'unsupported',
  range: MetricRange,
  columns: readonly Column[],
) => {
  const now = new Date();
  const { from, bucketSeconds } = historyWindow(
    range,
    now,
    defaultMetricSampleSeconds,
  );
  return {
    from: new Date(from * 1_000).toISOString(),
    to: now.toISOString(),
    bucketSeconds,
    retentionDays: null,
    state,
    at: [],
    history: Object.fromEntries(
      columns.map((name): [string, number[]] => [name, []]),
    ) as Record<Column, number[]>,
  };
};

const withoutHostHistory = (
  state: 'away' | 'unsupported',
  range: MetricRange,
): HostMetrics => ({
  ...withoutHistory(state, range, hostMetricColumns),
  now: null,
});

const withoutMachineHistory = (
  state: 'away' | 'unsupported',
  range: MetricRange,
): MachineMetrics => withoutHistory(state, range, machineMetricColumns);
