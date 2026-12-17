import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram } from '@prometheus-io/client';
import { MetricsService } from '../../metrics/metrics.service';
import type { HostId, HostState } from '../contracts/libvirt-host';
import type { PoolStats } from './call-pool';
import type { ConsoleSshMetricsSink } from '../console/ssh-console-sessions';
import type { CallObserver } from './host-call';

const hostStates: readonly HostState['state'][] = [
  'disabled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed',
];

/** What the host connections report. `LibvirtMetrics` implements it for Prometheus. */
export interface HostMetricsSink extends CallObserver {
  hostState(hostId: HostId, state: HostState['state']): void;
  /** In-flight and queued calls on the host's call pool. */
  pool(hostId: HostId, stats: PoolStats): void;
  /** Drops a removed host's series. */
  forget(hostId: HostId): void;
}

export const noHostMetrics: HostMetricsSink = {
  hostState: () => undefined,
  pool: () => undefined,
  forget: () => undefined,
  call: () => undefined,
};

@Injectable()
export class LibvirtMetrics implements HostMetricsSink, ConsoleSshMetricsSink {
  private readonly states: Gauge<'host' | 'state'>;
  private readonly inFlight: Gauge<'host'>;
  private readonly queued: Gauge<'host'>;
  private readonly durations: Histogram<'host' | 'procedure' | 'outcome'>;
  private readonly errors: Counter<'host' | 'procedure' | 'kind'>;
  private readonly consoleSessions: Gauge<'host'>;
  private readonly consoleChannels: Counter<'host' | 'outcome'>;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.states = new Gauge({
      name: 'rebroid_libvirt_host_state',
      help: 'One for the state a libvirt host is in, zero for the others.',
      labelNames: ['host', 'state'],
      registers,
    });
    this.inFlight = new Gauge({
      name: 'rebroid_libvirt_pool_in_flight',
      help: 'Calls running on a host call pool.',
      labelNames: ['host'],
      registers,
    });
    this.queued = new Gauge({
      name: 'rebroid_libvirt_pool_queued',
      help: 'Calls waiting for a slot on a host call pool.',
      labelNames: ['host'],
      registers,
    });
    this.durations = new Histogram({
      name: 'rebroid_libvirt_call_duration_seconds',
      help: 'libvirt call duration, queue time included, by procedure and outcome.',
      labelNames: ['host', 'procedure', 'outcome'],
      registers,
    });
    this.errors = new Counter({
      name: 'rebroid_libvirt_call_errors_total',
      help: 'Failed libvirt calls by procedure and error kind.',
      labelNames: ['host', 'procedure', 'kind'],
      registers,
    });
    this.consoleSessions = new Gauge({
      name: 'rebroid_vm_console_ssh_sessions_open',
      help: 'One while a remote host has a console SSH session open, zero otherwise.',
      labelNames: ['host'],
      registers,
    });
    this.consoleChannels = new Counter({
      name: 'rebroid_vm_console_ssh_channel_opens_total',
      help: 'Console channel opens on remote hosts by outcome: opened, refused or failed.',
      labelNames: ['host', 'outcome'],
      registers,
    });
  }

  consoleSshSession(hostId: HostId, open: boolean) {
    this.consoleSessions.set({ host: hostId }, open ? 1 : 0);
  }

  consoleSshChannel(hostId: HostId, outcome: 'opened' | 'refused' | 'failed') {
    this.consoleChannels.inc({ host: hostId, outcome });
  }

  hostState(hostId: HostId, state: HostState['state']) {
    for (const candidate of hostStates) {
      this.states.set(
        { host: hostId, state: candidate },
        candidate === state ? 1 : 0,
      );
    }
  }

  pool(hostId: HostId, stats: PoolStats) {
    this.inFlight.set({ host: hostId }, stats.inFlight);
    this.queued.set({ host: hostId }, stats.queued);
  }

  call(
    hostId: HostId,
    procedure: string,
    outcome: Parameters<CallObserver['call']>[2],
    seconds: number,
  ) {
    this.durations.observe({ host: hostId, procedure, outcome }, seconds);
    if (outcome !== 'ok' && outcome !== 'aborted') {
      this.errors.inc({ host: hostId, procedure, kind: outcome });
    }
  }

  forget(hostId: HostId) {
    for (const state of hostStates) {
      this.states.remove({ host: hostId, state });
    }
    this.inFlight.remove({ host: hostId });
    this.queued.remove({ host: hostId });
    this.consoleSessions.remove({ host: hostId });
  }
}
