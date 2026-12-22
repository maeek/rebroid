import { Injectable } from '@nestjs/common';
import { Counter, Histogram } from '@prometheus-io/client';
import type { AgentLinkObserver } from '@rebroid/agent-protocol';
import { MetricsService } from '../metrics/metrics.service';

@Injectable()
export class HostAgentMetrics implements AgentLinkObserver {
  private readonly durations: Histogram<'host' | 'operation' | 'outcome'>;
  private readonly refusals: Counter<'reason'>;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.durations = new Histogram({
      name: 'rebroid_agent_call_duration_seconds',
      help: 'Duration of calls to host agents, by operation and outcome.',
      labelNames: ['host', 'operation', 'outcome'],
      registers,
    });
    this.refusals = new Counter({
      name: 'rebroid_agent_refused_total',
      help: 'Connections of host agents that were refused, by reason.',
      labelNames: ['reason'],
      registers,
    });
  }

  call(hostId: string, operation: string, outcome: string, seconds: number) {
    this.durations.observe({ host: hostId, operation, outcome }, seconds);
  }

  refused(reason: string) {
    this.refusals.inc({ reason });
  }
}
