import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { defaultMetricSampleSeconds } from '@rebroid/core/contracts/metric-values';
import type {
  MetricSettings,
  MetricSettingsState,
} from '@rebroid/core/contracts/metrics';
import {
  METRIC_SETTINGS_STORAGE,
  type MetricSettingsStorage,
} from '../settings/contracts/settings-ports';
import { AgentMetricsService } from './agent-metrics.service';
import type { MetricSettingsPort } from './contracts/metric-settings.port';

/** Keeps how the hosts measure themselves, and tells the agents what an administrator chose. */
@Injectable()
export class MetricSettingsService
  implements MetricSettingsPort, OnModuleInit, OnModuleDestroy
{
  private readonly startup: MetricSettings;
  private saved: MetricSettings | undefined;
  private told: Promise<void> = Promise.resolve();
  private unsubscribe?: () => void;

  constructor(
    config: ConfigService,
    @Inject(METRIC_SETTINGS_STORAGE)
    private readonly storage: MetricSettingsStorage,
    private readonly agents: AgentMetricsService,
  ) {
    this.startup = {
      keepHistory: true,
      sampleSeconds: defaultMetricSampleSeconds,
      retentionDays: config.getOrThrow<number>('app.metrics.retentionDays'),
    };
  }

  // Before anything is measured: the first measurement also drops what is too old.
  async onModuleInit() {
    this.unsubscribe = await this.storage.subscribeMetricSettings((saved) => {
      // The file holds other settings too, and every agent would be told again.
      if (JSON.stringify(saved) === JSON.stringify(this.saved)) return;
      this.saved = saved;
      if (saved) this.told = this.agents.configure(saved);
    });
  }

  onModuleDestroy() {
    this.unsubscribe?.();
  }

  current(): MetricSettings {
    return this.saved ?? this.startup;
  }

  state(): MetricSettingsState {
    return { ...this.current(), hostsBehind: this.agents.hostsBehind() };
  }

  /** Answers when every agent that is connected was told. */
  async update(settings: MetricSettings): Promise<MetricSettingsState> {
    await this.storage.updateMetricSettings(settings);
    await this.told;
    return this.state();
  }
}
