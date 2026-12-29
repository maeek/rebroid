import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { MetricRange } from '@rebroid/core/contracts/metric-values';
import type { HostMetrics } from '@rebroid/core/contracts/metrics';
import { HostRecorder } from '@rebroid/core/host-metrics/host-recorder';
import type { readHost } from '@rebroid/core/host-metrics/read-host';
import { DataSource } from 'typeorm';
import { getErrorMessage } from '../common/error-message';
import { AgentMetricsService } from './agent-metrics.service';
import {
  METRIC_SETTINGS,
  type MetricSettingsPort,
} from './contracts/metric-settings.port';

/** What the host Rebroid runs on is called here, as the Docker pages call it. */
export const OWN_HOST = 'local';
/** Reads the host that Rebroid runs on. */
export const OWN_HOST_READER = Symbol('OWN_HOST_READER');

/** Measures the host Rebroid runs on, and asks the agents about the others. */
@Injectable()
export class HostMetricsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(HostMetricsService.name);
  private readonly ownHost: HostRecorder;
  private stop = () => undefined as void;

  constructor(
    @InjectDataSource() dataSource: DataSource,
    @Inject(METRIC_SETTINGS) settings: MetricSettingsPort,
    private readonly agents: AgentMetricsService,
    @Inject(OWN_HOST_READER) readOwnHost: typeof readHost,
  ) {
    this.ownHost = new HostRecorder(
      dataSource,
      () => settings.current(),
      () => readOwnHost(),
    );
  }

  onApplicationBootstrap() {
    this.stop = this.ownHost.start((error) =>
      this.logger.warn(
        `Could not measure this host: ${getErrorMessage(error, 'unknown error')}`,
      ),
    );
  }

  onModuleDestroy() {
    this.stop();
  }

  metrics(hostId: string, range: MetricRange): Promise<HostMetrics> {
    return hostId === OWN_HOST
      ? this.ownHost.metrics(range)
      : this.agents.hostMetrics(hostId, range);
  }
}
