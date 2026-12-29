import { Module } from '@nestjs/common';
import { readHost } from '@rebroid/core/host-metrics/read-host';
import { AlertSourcesModule } from '../alerts/alert-sources.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HostAgentsModule } from '../host-agents/host-agents.module';
import { SettingsModule } from '../settings/settings.module';
import { AgentMetricsService } from './agent-metrics.service';
import { AGENT_METRICS } from './contracts/agent-metrics.port';
import { HostAlertsSource } from './host-alerts.source';
import { HostMetricsController } from './host-metrics.controller';
import { METRIC_SETTINGS } from './contracts/metric-settings.port';
import { MetricSettingsController } from './metric-settings.controller';
import { MetricSettingsService } from './metric-settings.service';
import { HostMetricsService, OWN_HOST_READER } from './host-metrics.service';

/** CPU, memory, disks, network and temperatures of the hosts, with their history. */
@Module({
  imports: [
    AlertSourcesModule,
    FeatureFlagsModule,
    HostAgentsModule,
    SettingsModule,
  ],
  controllers: [HostMetricsController, MetricSettingsController],
  providers: [
    AgentMetricsService,
    HostMetricsService,
    HostAlertsSource,
    MetricSettingsService,
    { provide: METRIC_SETTINGS, useExisting: MetricSettingsService },
    { provide: AGENT_METRICS, useExisting: AgentMetricsService },
    { provide: OWN_HOST_READER, useValue: () => readHost() },
  ],
  exports: [AGENT_METRICS, METRIC_SETTINGS],
})
export class HostMetricsModule {}
