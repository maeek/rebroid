import { Injectable } from '@nestjs/common';
import { Counter, Gauge } from '@prometheus-io/client';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import { MetricsService } from '../../../metrics/metrics.service';
import type { ConsoleCloseReason } from '../../../console-sessions/console-close-reasons';
import type { ConsoleDirection } from '../../../console-sessions/vnc/console-pipe';

export type ConsoleMintOutcome =
  | 'minted'
  | 'unavailable_state'
  | 'revoked'
  | 'setup_required'
  | 'restart_required'
  | 'unreachable'
  | 'forwarding_refused'
  | 'needs_full_access'
  | 'workflow'
  | 'address_unknown'
  | 'rate_limited'
  | 'limit';

export type ConsoleAdmissionOutcome =
  'admitted' | 'refused' | 'unverified' | 'limit';

/** `unknown` for a browser whose session does not exist. */
type AdmissionProtocol = RemoteDesktopProtocol | 'unknown';

/** Prometheus series of the virtual machine consoles and of the remote desktops linked to a machine, by what they speak. */
@Injectable()
export class ConsoleMetrics {
  private readonly open: Gauge<'host' | 'protocol'>;
  private readonly automations: Gauge<'host'>;
  private readonly mints: Counter<'outcome' | 'protocol'>;
  private readonly admissions: Counter<'outcome' | 'protocol'>;
  private readonly closes: Counter<'reason' | 'protocol'>;
  private readonly bytes: Counter<'direction' | 'protocol'>;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.open = new Gauge({
      name: 'rebroid_vm_console_sessions_open',
      help: 'Viewer consoles open now, by host and protocol.',
      labelNames: ['host', 'protocol'],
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
      help: 'Console sessions asked for, by outcome and protocol.',
      labelNames: ['outcome', 'protocol'],
      registers,
    });
    this.admissions = new Counter({
      name: 'rebroid_vm_console_admissions_total',
      help: 'Browser connections to a console session, by outcome and protocol.',
      labelNames: ['outcome', 'protocol'],
      registers,
    });
    this.closes = new Counter({
      name: 'rebroid_vm_console_closes_total',
      help: 'Consoles that closed, by reason and protocol.',
      labelNames: ['reason', 'protocol'],
      registers,
    });
    this.bytes = new Counter({
      name: 'rebroid_vm_console_bytes_total',
      help: 'Bytes through the consoles, towards the browser or towards the machine.',
      labelNames: ['direction', 'protocol'],
      registers,
    });
  }

  mint(protocol: RemoteDesktopProtocol, outcome: ConsoleMintOutcome) {
    this.mints.inc({ outcome, protocol });
  }

  admission(protocol: AdmissionProtocol, outcome: ConsoleAdmissionOutcome) {
    this.admissions.inc({ outcome, protocol });
  }

  opened(protocol: RemoteDesktopProtocol, hostId: string) {
    this.open.inc({ host: hostId, protocol });
  }

  closed(
    protocol: RemoteDesktopProtocol,
    hostId: string,
    reason: ConsoleCloseReason,
  ) {
    this.open.dec({ host: hostId, protocol });
    this.closes.inc({ reason, protocol });
  }

  automationOpened(hostId: string) {
    this.automations.inc({ host: hostId });
  }

  automationClosed(hostId: string) {
    this.automations.dec({ host: hostId });
  }

  transferred(
    protocol: RemoteDesktopProtocol,
    direction: ConsoleDirection,
    bytes: number,
  ) {
    this.bytes.inc({ direction, protocol }, bytes);
  }
}
