import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DockerContainerRow } from '@rebroid/core/contracts/docker';
import type { MetricRange } from '@rebroid/core/contracts/metric-values';
import type {
  ContainerMetrics,
  ContainerUsageNow,
} from '@rebroid/core/contracts/metrics';
import {
  ContainerRecorder,
  containerSubject,
} from '@rebroid/core/metric-history/container-recorder';
import { maxGapSecondsOf } from '@rebroid/core/metric-history/history-window';
import type { PlatformContainer } from '@rebroid/engine-adapter/contracts';
import { DataSource } from 'typeorm';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  AGENT_METRICS,
  type AgentMetricsPort,
} from '../../host-metrics/contracts/agent-metrics.port';
import {
  METRIC_SETTINGS,
  type MetricSettingsPort,
} from '../../host-metrics/contracts/metric-settings.port';
import { isLocalHost } from '../hosts/docker-host-id';

interface AskedHost {
  askedAt: number;
  usage: ContainerUsageNow[];
  /** While the agent is asked again. */
  pending: Promise<void> | null;
}

/** Measures the containers of Rebroid's own host, and asks the agents about those of the others. */
@Injectable()
export class ContainerMetricsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ContainerMetricsService.name);
  private readonly ownHost: ContainerRecorder;
  private readonly asked = new Map<string, AskedHost>();
  private stop = () => undefined as void;

  constructor(
    @InjectDataSource() dataSource: DataSource,
    @Inject(METRIC_SETTINGS) private readonly settings: MetricSettingsPort,
    features: FeatureFlagsService,
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(AGENT_METRICS) private readonly agents: AgentMetricsPort,
  ) {
    // Old samples are still dropped while Docker is off.
    const whileOn = async <T>(read: () => Promise<T[]>) =>
      features.isEnabled(DOCKER_FEATURE) ? read() : [];
    this.ownHost = new ContainerRecorder(dataSource, () => settings.current(), {
      list: () => whileOn(() => containers.listPlatformContainers()),
      measure: () => whileOn(() => containers.measurePlatformContainers()),
    });
  }

  onApplicationBootstrap() {
    this.stop = this.ownHost.start((error) =>
      // An engine that is away is told elsewhere, and this comes with every measurement.
      this.logger.debug(
        `The containers were not measured: ${getErrorMessage(error, 'unknown error')}`,
      ),
    );
  }

  onModuleDestroy() {
    this.stop();
  }

  /** Measures the containers of Rebroid's own host once. */
  sample(now?: Date): Promise<void> {
    return this.ownHost.sample(now);
  }

  /** Adds what each container of a host used lately. */
  async withUsage<Row extends { id: string }>(
    hostId: string,
    rows: Row[] | Promise<Row[]>,
  ): Promise<(Row & Pick<DockerContainerRow, 'usage'>)[]> {
    // Side by side, so that a list takes no longer for it.
    const [usage, listed] = await Promise.all([
      isLocalHost(hostId) ? this.ownHost.usage() : this.usageOf(hostId),
      rows,
    ]);
    const byId = new Map(usage.map(({ id, ...values }) => [id, values]));
    return listed.map((row) => ({ ...row, usage: byId.get(row.id) ?? null }));
  }

  async metrics(
    hostId: string,
    containerId: string,
    range: MetricRange,
  ): Promise<ContainerMetrics> {
    const container = (await this.listOf(hostId)).find(
      ({ id }) => id === containerId || id.startsWith(containerId),
    );
    const name = container ? containerSubject(container) : containerId;
    return isLocalHost(hostId)
      ? this.ownHost.metrics(name, range)
      : this.agents.containerMetrics(hostId, name, range);
  }

  private listOf(hostId: string): Promise<PlatformContainer[]> {
    return isLocalHost(hostId)
      ? this.containers.listPlatformContainers()
      : this.hosts.remote(hostId).inventory.listContainers();
  }

  /**
   * What the agent said last, while that is still current. An answer older than
   * half the time between measurements is renewed, and nobody waits for it.
   */
  private async usageOf(hostId: string): Promise<ContainerUsageNow[]> {
    const last = this.asked.get(hostId);
    const age = last ? Date.now() - last.askedAt : Number.POSITIVE_INFINITY;
    const { sampleSeconds } = this.settings.current();
    if (last && age < (sampleSeconds * 1_000) / 2) return last.usage;
    const pending = last?.pending ?? this.askAgent(hostId, last);
    if (last && age <= maxGapSecondsOf(sampleSeconds) * 1_000)
      return last.usage;
    await pending;
    return this.asked.get(hostId)?.usage ?? [];
  }

  private askAgent(hostId: string, last: AskedHost | undefined) {
    const pending = this.agents.containerUsage(hostId).then((usage) => {
      this.asked.set(hostId, { askedAt: Date.now(), usage, pending: null });
    });
    this.asked.set(hostId, {
      askedAt: last?.askedAt ?? 0,
      usage: last?.usage ?? [],
      pending,
    });
    return pending;
  }
}
