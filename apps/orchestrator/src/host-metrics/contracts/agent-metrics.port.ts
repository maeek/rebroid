import type { MetricRange } from '@rebroid/core/contracts/metric-values';
import type {
  ContainerMetrics,
  ContainerUsageNow,
  MachineMetrics,
} from '@rebroid/core/contracts/metrics';

export const AGENT_METRICS = Symbol('AGENT_METRICS');

/** What the agents of other hosts measured on them. Each keeps the history of its host. */
export interface AgentMetricsPort {
  /** What the running containers of a host use now. Empty when its agent cannot say. */
  containerUsage(hostId: string): Promise<ContainerUsageNow[]>;
  /** What the containers of this name used on a host. Refuses while its agent cannot answer. */
  containerMetrics(
    hostId: string,
    name: string,
    range: MetricRange,
  ): Promise<ContainerMetrics>;
  /** What a virtual machine used on a host, or why nobody can say. */
  machineMetrics(
    hostId: string,
    uuid: string,
    range: MetricRange,
  ): Promise<MachineMetrics>;
}
