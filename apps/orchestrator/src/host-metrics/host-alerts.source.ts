import { Inject, Injectable } from '@nestjs/common';
import type { AlertKind } from '@rebroid/core/contracts/alert-values';
import type { HostMetrics, HostUsage } from '@rebroid/core/contracts/metrics';
import {
  ALERT_SOURCES,
  type AlertCheck,
  type AlertFinding,
  type AlertLimits,
  type AlertSource,
  type AlertSubject,
} from '../alerts/contracts/alert-sources.port';
import { HOST_AGENTS } from '../host-agents/contracts/host-agents.port';
import type { HostAgentsPort } from '../host-agents/contracts/host-agents.port';
import { AgentMetricsService } from './agent-metrics.service';
import { HostMetricsService, OWN_HOST } from './host-metrics.service';
import { isSustained } from './sustained';

/** So far below its limit a value has to fall, or one that hovers there would alert again and again. */
const recoveryMargin = 5;

type LastingKind = 'host.cpu' | 'host.memory' | 'host.temperature';
const lastingKinds: readonly LastingKind[] = [
  'host.cpu',
  'host.memory',
  'host.temperature',
];

const shareOf = (used: number | null, total: number | null) =>
  used !== null && total ? (used / total) * 100 : null;

const valueNow = (usage: HostUsage, kind: LastingKind): number | null => {
  switch (kind) {
    case 'host.cpu':
      return usage.cpuPercent;
    case 'host.memory':
      return shareOf(usage.memoryUsedBytes, usage.memoryTotalBytes);
    case 'host.temperature':
      return usage.cpuCelsius;
  }
};

const valuesOf = (
  { history }: HostMetrics,
  kind: LastingKind,
): (number | null)[] => {
  switch (kind) {
    case 'host.cpu':
      return history.cpuPercent;
    case 'host.memory':
      return history.memoryUsedBytes.map((used, index) =>
        shareOf(used, history.memoryTotalBytes[index]),
      );
    case 'host.temperature':
      return history.cpuCelsius;
  }
};

interface WatchedHost {
  id: string;
  /** Null for the host Rebroid runs on. */
  name: string | null;
  /** Null when it did not answer. */
  metrics: HostMetrics | null;
}

/** Watches the hosts: what they use, their temperature, and whether their agent is there. */
@Injectable()
export class HostAlertsSource implements AlertSource {
  readonly kinds = [
    ...lastingKinds,
    'host.disk',
    'host.away',
  ] as const satisfies readonly AlertKind[];

  constructor(
    @Inject(ALERT_SOURCES) sources: AlertSource[],
    @Inject(HOST_AGENTS) private readonly agents: HostAgentsPort,
    private readonly agentMetrics: AgentMetricsService,
    private readonly metrics: HostMetricsService,
  ) {
    sources.push(this);
  }

  async check(limits: AlertLimits, now: Date): Promise<AlertCheck> {
    const measures = [...lastingKinds, 'host.disk' as const].some((kind) =>
      limits.has(kind),
    );
    const hosts = await Promise.all(
      [
        { id: OWN_HOST, name: null },
        ...this.agents
          .hosts()
          .filter(({ id }) => this.agentMetrics.isFollowed(id))
          .map(({ id, name }) => ({ id, name })),
      ].map(async (host): Promise<WatchedHost> => ({
        ...host,
        metrics: measures
          ? await this.metrics.metrics(host.id, '1h').catch(() => null)
          : null,
      })),
    );
    const byId = new Map(hosts.map((host) => [host.id, host]));
    return {
      found: hosts.flatMap((host) => [
        ...this.away(host, limits, now),
        ...lasting(host, limits, now),
        ...fullDisks(host, limits),
      ]),
      endOf: (open) => this.endOf(open, byId.get(open.hostId), limits),
    };
  }

  private away(
    { id, name }: WatchedHost,
    limits: AlertLimits,
    now: Date,
  ): AlertFinding[] {
    const minutes = limits.get('host.away')?.minutes;
    const since = this.agentMetrics.awaySince(id);
    if (minutes == null || !since) return [];
    return now.getTime() - since.getTime() >= minutes * 60_000
      ? [{ kind: 'host.away', hostId: id, hostName: name, target: null }]
      : [];
  }

  private endOf(
    { kind, hostId, target }: AlertSubject,
    host: WatchedHost | undefined,
    limits: AlertLimits,
  ): 'recovered' | 'gone' | null {
    if (!host) return 'gone';
    if (kind === 'host.away')
      // It has been away for less than its rule says since Rebroid started again.
      return this.agentMetrics.awaySince(hostId) ? null : 'recovered';
    const { metrics } = host;
    if (metrics?.state === 'unsupported') return 'gone';
    if (!metrics?.now) return null;
    let value: number | null;
    if (kind === 'host.disk') {
      const disk = metrics.now.disks.find(({ device }) => device === target);
      if (!disk) return 'gone';
      value = shareOf(disk.usedBytes, disk.totalBytes);
    } else {
      value = valueNow(metrics.now, kind as LastingKind);
    }
    const limit = limits.get(kind)?.limit;
    if (value === null || limit == null) return null;
    return value < limit - Math.min(recoveryMargin, limit / 2)
      ? 'recovered'
      : null;
  }
}

const lasting = (
  { id, name, metrics }: WatchedHost,
  limits: AlertLimits,
  now: Date,
): AlertFinding[] => {
  const usage = metrics?.now;
  if (!usage) return [];
  return lastingKinds.flatMap((kind) => {
    const { limit, minutes } = limits.get(kind) ?? {};
    const value = valueNow(usage, kind);
    if (limit == null || minutes == null || value === null || value < limit)
      return [];
    return isSustained(
      metrics.at,
      valuesOf(metrics, kind),
      { limit, minutes },
      // The last hour has a point for each measurement.
      metrics.bucketSeconds,
      now,
    )
      ? [{ kind, hostId: id, hostName: name, target: null, value }]
      : [];
  });
};

/** Each disk by itself, because a full one hides behind the sum of all. */
const fullDisks = (
  { id, name, metrics }: WatchedHost,
  limits: AlertLimits,
): AlertFinding[] => {
  const limit = limits.get('host.disk')?.limit;
  if (limit == null) return [];
  return (metrics?.now?.disks ?? []).flatMap(
    ({ device, usedBytes, totalBytes }) => {
      const value = shareOf(usedBytes, totalBytes);
      return value !== null && value >= limit
        ? [
            {
              kind: 'host.disk' as const,
              hostId: id,
              hostName: name,
              target: device,
              value,
            },
          ]
        : [];
    },
  );
};
