import { ConsoleQueueLimit } from './console-queue-limit';

interface BrowserBackpressureOptions {
  /** Where the bytes come from. It is paused while too many wait for the browser. */
  source: { pause(): unknown; resume(): unknown };
  /** A pause in which the browser takes nothing for this long calls `onSlow`. */
  slowMs: number;
  onSlow: () => void;
  /** A pause ended, also because the session did. */
  onPaused?: (durationMs: number) => void;
}

/**
 * Pauses the source of a session while its browser is behind. How much may wait
 * follows from how fast the browser takes it. The source goes on once half of
 * that is left, and a browser that keeps taking bytes is never too slow.
 */
export class BrowserBackpressure {
  private readonly limit = new ConsoleQueueLimit();
  /** Bytes for the browser that its connection did not take yet. */
  private unsent = 0;
  private pausedAt = 0;
  private slowTimer: NodeJS.Timeout | undefined;

  constructor(private readonly options: BrowserBackpressureOptions) {}

  /** The source gave these bytes for the browser. */
  queued(bytes: number) {
    if (this.unsent === 0) this.limit.started(performance.now());
    this.unsent += bytes;
    if (this.slowTimer || this.unsent <= this.limit.bytes) return;
    this.options.source.pause();
    this.pausedAt = performance.now();
    this.slowTimer = setTimeout(this.options.onSlow, this.options.slowMs);
  }

  /** The browser's connection took these bytes. */
  taken(bytes: number) {
    this.unsent -= bytes;
    this.limit.drained(bytes, performance.now());
    if (!this.slowTimer) return;
    if (this.unsent > this.limit.bytes / 2) {
      this.slowTimer.refresh();
      return;
    }
    this.stop();
    this.options.source.resume();
  }

  /** Ends a pause without resuming the source. Call it when the session ends. */
  stop() {
    if (!this.slowTimer) return;
    clearTimeout(this.slowTimer);
    this.slowTimer = undefined;
    this.options.onPaused?.(performance.now() - this.pausedAt);
  }
}
