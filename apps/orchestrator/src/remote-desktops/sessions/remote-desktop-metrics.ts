import { Injectable } from '@nestjs/common';
import { Counter, Gauge } from '@prometheus-io/client';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { ConsoleCloseReason } from '../../console-sessions/console-close-reasons';
import { MetricsService } from '../../metrics/metrics.service';

type MintOutcome =
  'minted' | 'revoked' | 'limit' | 'unavailable' | 'rate_limited';
type AdmissionOutcome = 'admitted' | 'refused' | 'unverified' | 'limit';

/** Which way bytes went. */
export type RemoteDesktopDirection = 'to_browser' | 'to_guest';

/** Prometheus series of the remote desktops. No series names a computer. */
@Injectable()
export class RemoteDesktopMetrics {
  private readonly open: Gauge<'protocol'>;
  private readonly mints: Counter<'outcome'>;
  private readonly admissions: Counter<'outcome' | 'protocol'>;
  private readonly closes: Counter<'reason' | 'protocol'>;
  private readonly bytes: Counter<'direction' | 'protocol'>;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.open = new Gauge({
      name: 'rebroid_remote_desktop_sessions_open',
      help: 'Remote desktop sessions open now, by protocol.',
      labelNames: ['protocol'],
      registers,
    });
    this.mints = new Counter({
      name: 'rebroid_remote_desktop_mints_total',
      help: 'Remote desktop sessions asked for, by outcome.',
      labelNames: ['outcome'],
      registers,
    });
    this.admissions = new Counter({
      name: 'rebroid_remote_desktop_admissions_total',
      help: 'Browser connections to a remote desktop session, by outcome and protocol.',
      labelNames: ['outcome', 'protocol'],
      registers,
    });
    this.closes = new Counter({
      name: 'rebroid_remote_desktop_closes_total',
      help: 'Remote desktop sessions that closed, by reason and protocol.',
      labelNames: ['reason', 'protocol'],
      registers,
    });
    this.bytes = new Counter({
      name: 'rebroid_remote_desktop_bytes_total',
      help: 'Bytes through the remote desktop sessions, towards the browser or towards the computer.',
      labelNames: ['direction', 'protocol'],
      registers,
    });
  }

  mint(outcome: MintOutcome) {
    this.mints.inc({ outcome });
  }

  /** `unknown` for a browser whose session does not exist. */
  admission(
    protocol: RemoteDesktopProtocol | 'unknown',
    outcome: AdmissionOutcome,
  ) {
    this.admissions.inc({ outcome, protocol });
  }

  opened(protocol: RemoteDesktopProtocol) {
    this.open.inc({ protocol });
  }

  closed(protocol: RemoteDesktopProtocol, reason: ConsoleCloseReason) {
    this.open.dec({ protocol });
    this.closes.inc({ reason, protocol });
  }

  transferred(
    protocol: RemoteDesktopProtocol,
    direction: RemoteDesktopDirection,
    bytes: number,
  ) {
    this.bytes.inc({ direction, protocol }, bytes);
  }
}
