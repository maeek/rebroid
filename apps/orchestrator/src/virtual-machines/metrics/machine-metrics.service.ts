import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { MetricRange } from '@rebroid/core/contracts/metric-values';
import type { MachineMetrics } from '@rebroid/core/contracts/metrics';
import { MachineRecorder } from '@rebroid/core/metric-history/machine-recorder';
import type { MachineReading } from '@rebroid/core/metric-history/machine-usage';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { DataSource } from 'typeorm';
import { getErrorMessage } from '../../common/error-message';
import {
  AGENT_METRICS,
  type AgentMetricsPort,
} from '../../host-metrics/contracts/agent-metrics.port';
import {
  METRIC_SETTINGS,
  type MetricSettingsPort,
} from '../../host-metrics/contracts/metric-settings.port';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';

/**
 * Measures the machines of Rebroid's own host, and asks the agents about those
 * of the others. Nobody measures the machines of a host over SSH.
 */
@Injectable()
export class MachineMetricsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MachineMetricsService.name);
  private readonly ownHost: MachineRecorder;
  private stop = () => undefined as void;

  constructor(
    @InjectDataSource() dataSource: DataSource,
    @Inject(METRIC_SETTINGS) settings: MetricSettingsPort,
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_INVENTORY) private readonly inventory: LibvirtInventoryPort,
    private readonly model: InventoryReadModel,
    @Inject(AGENT_METRICS) private readonly agents: AgentMetricsPort,
  ) {
    this.ownHost = new MachineRecorder(dataSource, () => settings.current(), {
      measure: () => this.measureOwnHost(),
    });
  }

  onApplicationBootstrap() {
    this.stop = this.ownHost.start((error) =>
      this.logger.debug(
        `The virtual machines were not measured: ${getErrorMessage(error, 'unknown error')}`,
      ),
    );
  }

  onModuleDestroy() {
    this.stop();
  }

  /** Measures the machines of Rebroid's own host once. */
  sample(now?: Date): Promise<void> {
    return this.ownHost.sample(now);
  }

  async metrics(
    caller: Caller,
    { hostId, uuid }: MachineRef,
    range: MetricRange,
  ): Promise<MachineMetrics> {
    this.model.assertVisible(caller, { hostId, uuid });
    return this.localHost()?.id === hostId
      ? this.ownHost.metrics(uuid, range)
      : this.agents.machineMetrics(hostId, uuid, range);
  }

  private localHost() {
    return this.hosts.list().find(({ kind }) => kind === 'local');
  }

  /** Nothing while libvirt is away, and while virtual machines are off, which stops the host. */
  private async measureOwnHost(): Promise<MachineReading[]> {
    const host = this.localHost();
    if (host?.state.state !== 'connected') return [];
    const machines = await this.inventory.listMachineStats(host.id);
    return machines.map(({ uuid, stats }) => ({
      uuid,
      stats: this.model.withVcpus({ hostId: host.id, uuid }, stats) ?? stats,
    }));
  }
}
