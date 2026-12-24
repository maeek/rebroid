import { Injectable } from '@nestjs/common';
import { Counter, Gauge } from '@prometheus-io/client';
import type { ConsoleCloseReason } from '../../console-sessions/console-close-reasons';
import { MetricsService } from '../../metrics/metrics.service';

type StreamMintOutcome = 'minted' | 'revoked' | 'limit';

/** Which way bytes went. */
export type StreamDirection = 'to_browser' | 'to_workspace';

/** Prometheus series of the streams of container workspaces. */
@Injectable()
export class WorkspaceStreamMetrics {
  private readonly open: Gauge;
  private readonly mints: Counter<'outcome'>;
  private readonly opens: Counter;
  private readonly closes: Counter<'reason'>;
  private readonly bytes: Counter<'direction'>;
  private readonly pausedSeconds: Counter;
  private readonly tokenFailures: Counter;

  constructor(metrics: MetricsService) {
    const registers = [metrics.registry];
    this.open = new Gauge({
      name: 'rebroid_workspace_streams_open',
      help: 'Container streams open now.',
      registers,
    });
    this.mints = new Counter({
      name: 'rebroid_workspace_stream_mints_total',
      help: 'Tickets asked for a running container, by outcome.',
      labelNames: ['outcome'],
      registers,
    });
    this.opens = new Counter({
      name: 'rebroid_workspace_stream_opens_total',
      help: 'Container streams that opened.',
      registers,
    });
    this.closes = new Counter({
      name: 'rebroid_workspace_stream_closes_total',
      help: 'Browser connections to a container stream that ended, by reason, also those that never opened.',
      labelNames: ['reason'],
      registers,
    });
    this.bytes = new Counter({
      name: 'rebroid_workspace_stream_bytes_total',
      help: 'Bytes through the container streams, towards the browser or towards the container.',
      labelNames: ['direction'],
      registers,
    });
    this.pausedSeconds = new Counter({
      name: 'rebroid_workspace_stream_paused_seconds_total',
      help: 'Time that container streams waited for a slow browser.',
      registers,
    });
    this.tokenFailures = new Counter({
      name: 'rebroid_workspace_stream_token_failures_total',
      help: 'Containers that could not be told that a stream ended.',
      registers,
    });
  }

  mint(outcome: StreamMintOutcome) {
    this.mints.inc({ outcome });
  }

  opened() {
    this.open.inc();
    this.opens.inc();
  }

  closed(reason: ConsoleCloseReason, wasOpen: boolean) {
    if (wasOpen) this.open.dec();
    this.closes.inc({ reason });
  }

  transferred(direction: StreamDirection, bytes: number) {
    this.bytes.inc({ direction }, bytes);
  }

  paused(durationMs: number) {
    this.pausedSeconds.inc(durationMs / 1_000);
  }

  tokensNotWritten() {
    this.tokenFailures.inc();
  }
}
