const MINUTE_MS = 60_000;

/** Counts up to `limit` and starts over a minute after its first count. */
export class MinuteLimit {
  #startedAt = -Infinity;
  #used = 0;

  constructor(
    private readonly limit: number,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** False while the minute's limit is exceeded. */
  take(amount: number): boolean {
    const now = this.now();
    if (now - this.#startedAt >= MINUTE_MS) {
      this.#startedAt = now;
      this.#used = 0;
    }
    this.#used += amount;
    return this.#used <= this.limit;
  }

  /** Refuses everything for a minute from now. */
  exhaust(): void {
    this.#startedAt = this.now();
    this.#used = Infinity;
  }
}
