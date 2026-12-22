const mebibyte = 1024 * 1024;

export const consoleQueueLimits = {
  /** How much picture may wait for the browser, in time. */
  queueMs: 250,
  /** The limit never goes under this, however slow the browser is. */
  minBytes: 64 * 1024,
  /** ...or over this, however fast. */
  maxBytes: 8 * mebibyte,
  /** The time with bytes waiting that one measurement covers. */
  sampleMs: 100,
} as const;

const { queueMs, minBytes, maxBytes, sampleMs } = consoleQueueLimits;
const minRate = minBytes / queueMs;

/**
 * How many bytes may wait for the browser: about `queueMs` of picture at the
 * rate they drain. Only time with bytes waiting is measured, so a quiet
 * screen does not look like a slow connection.
 */
export class ConsoleQueueLimit {
  /** Bytes per millisecond. */
  private rate = minRate;
  private sampleBytes = 0;
  private busyMs = 0;
  private lastAt = 0;

  /** The queue was empty and now has bytes. */
  started(now: number) {
    this.lastAt = now;
  }

  /** Bytes left the queue. */
  drained(bytes: number, now: number) {
    this.sampleBytes += bytes;
    this.busyMs += now - this.lastAt;
    this.lastAt = now;
    if (this.busyMs < sampleMs) return;
    // Slower counts at once. Faster at most doubles, because the buffers on the way take a first burst much faster than the browser does.
    this.rate = Math.max(
      minRate,
      Math.min(this.sampleBytes / this.busyMs, this.rate * 2),
    );
    this.sampleBytes = 0;
    this.busyMs = 0;
  }

  get bytes(): number {
    return Math.min(maxBytes, this.rate * queueMs);
  }
}
