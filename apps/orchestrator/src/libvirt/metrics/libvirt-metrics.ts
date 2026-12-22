import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram } from '@prometheus-io/client';
import type { HostMetricsSink } from '@rebroid/libvirt-adapter';
import type { SshLibvirtMetrics } from '@rebroid/libvirt-adapter/ssh';
import type { HostId, HostState } from '@rebroid/libvirt-adapter/contracts';
import { MetricsService } from '../../metrics/metrics.service';

const hostStates: readonly HostState['state'][] = [
  'disabled',
  'not-enrolled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed',
];

type HostLane = Parameters<HostMetricsSink['pool']>[2];

const hostLanes = Object.keys({
  events: true,
  read: true,
  slow: true,
  pools: true,
  change: true,
  long: true,
  power: true,
} satisfies Record<HostLane, true>) as HostLane[];

@Injectable()
export class LibvirtMetrics implements SshLibvirtMetrics {
  private readonly states: Gauge<'host' | 'state'>;
  private readonly inFlight: Gauge<'host' | 'lane'>;
  private readonly queued: Gauge<'host' | 'lane'>;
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
      help: 'Calls running on a lane of a host.',
      labelNames: ['host', 'lane'],
      registers,
    });
    this.queued = new Gauge({
      name: 'rebroid_libvirt_pool_queued',
      help: 'Calls waiting for a slot on a lane of a host.',
      labelNames: ['host', 'lane'],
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
      help: 'One while an SSH host has a console SSH session open, zero otherwise.',
      labelNames: ['host'],
      registers,
    });
    this.consoleChannels = new Counter({
      name: 'rebroid_vm_console_ssh_channel_opens_total',
      help: 'Console channel opens on SSH hosts by outcome: opened, refused or failed.',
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

  pool(
    hostId: HostId,
    stats: Parameters<HostMetricsSink['pool']>[1],
    lane: HostLane,
  ) {
    this.inFlight.set({ host: hostId, lane }, stats.inFlight);
    this.queued.set({ host: hostId, lane }, stats.queued);
  }

  call(
    hostId: HostId,
    procedure: string,
    outcome: Parameters<HostMetricsSink['call']>[2],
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
    for (const lane of hostLanes) {
      this.inFlight.remove({ host: hostId, lane });
      this.queued.remove({ host: hostId, lane });
    }
    this.consoleSessions.remove({ host: hostId });
  }
}
