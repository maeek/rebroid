import { Injectable } from '@nestjs/common';
import { Counter, Gauge } from '@prometheus-io/client';
import { MetricsService } from '../../../metrics/metrics.service';
import type { ConsoleCloseReason } from '../../../console-sessions/console-close-reasons';
import type { ConsoleDirection } from './console-pipe';

export type ConsoleMintOutcome =
  | 'minted'
  | 'unavailable_state'
  | 'revoked'
  | 'setup_required'
  | 'restart_required'
  | 'unreachable'
  | 'forwarding_refused'
  | 'limit';

export type ConsoleAdmissionOutcome =
  'admitted' | 'refused' | 'unverified' | 'limit';

/** Prometheus series of the virtual machine consoles. */
@Injectable()
export class ConsoleMetrics {
  private readonly open: Gauge<'host'>;
  private readonly automations: Gauge<'host'>;
  private readonly mints: Counter<'outcome'>;
  private readonly admissions: Counter<'outcome'>;
  private readonly closes: Counter<'reason'>;
  private readonly bytes: Counter<'direction'>;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.open = new Gauge({
      name: 'rebroid_vm_console_sessions_open',
      help: 'Viewer consoles open now, by host.',
      labelNames: ['host'],
      registers,
    });
    this.automations = new Gauge({
      name: 'rebroid_vm_console_automation_open',
      help: 'Automation consoles (one connection per machine) open now, by host.',
      labelNames: ['host'],
      registers,
    });
    this.mints = new Counter({
      name: 'rebroid_vm_console_mints_total',
      help: 'Console sessions asked for, by outcome.',
      labelNames: ['outcome'],
      registers,
    });
    this.admissions = new Counter({
      name: 'rebroid_vm_console_admissions_total',
      help: 'Browser connections to a console session, by outcome.',
      labelNames: ['outcome'],
      registers,
    });
    this.closes = new Counter({
      name: 'rebroid_vm_console_closes_total',
      help: 'Consoles that closed, by reason.',
      labelNames: ['reason'],
      registers,
    });
    this.bytes = new Counter({
      name: 'rebroid_vm_console_bytes_total',
      help: 'Bytes through the consoles, towards the browser or towards the machine.',
      labelNames: ['direction'],
      registers,
    });
  }

  mint(outcome: ConsoleMintOutcome) {
    this.mints.inc({ outcome });
  }

  admission(outcome: ConsoleAdmissionOutcome) {
    this.admissions.inc({ outcome });
  }

  opened(hostId: string) {
    this.open.inc({ host: hostId });
  }

  closed(hostId: string, reason: ConsoleCloseReason) {
    this.open.dec({ host: hostId });
    this.closes.inc({ reason });
  }

  automationOpened(hostId: string) {
    this.automations.inc({ host: hostId });
  }

  automationClosed(hostId: string) {
    this.automations.dec({ host: hostId });
  }

  transferred(direction: ConsoleDirection, bytes: number) {
    this.bytes.inc({ direction }, bytes);
  }
}
