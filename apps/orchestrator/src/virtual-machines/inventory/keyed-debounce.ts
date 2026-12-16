/**
 * Runs one task per key after the key has been quiet for `delayMs`, at most
 * `maxWaitMs` after the first request. Requests that arrive while the task
 * runs make it run once more afterwards, so a change is never lost between a
 * read starting and its result being used. Tasks of one key never overlap.
 */
export class KeyedDebounce {
  readonly #entries = new Map<
    string,
    {
      timer: NodeJS.Timeout | null;
      firstAt: number;
      running: Promise<void> | null;
    }
  >();
  #disposed = false;

  constructor(
    private readonly delayMs: number,
    private readonly maxWaitMs: number,
    private readonly onError: (key: string, error: unknown) => void,
  ) {}

  schedule(key: string, task: () => Promise<void>): void {
    if (this.#disposed) return;
    const now = Date.now();
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { timer: null, firstAt: now, running: null };
      this.#entries.set(key, entry);
    }
    if (entry.timer) clearTimeout(entry.timer);
    else entry.firstAt = now;
    const wait = Math.max(
      0,
      Math.min(this.delayMs, entry.firstAt + this.maxWaitMs - now),
    );
    const current = entry;
    current.timer = setTimeout(() => {
      current.timer = null;
      const run = async () => {
        try {
          await task();
        } catch (error) {
          this.onError(key, error);
        }
      };
      current.running = (current.running ?? Promise.resolve())
        .then(run)
        .finally(() => {
          if (!current.timer && this.#entries.get(key) === current) {
            this.#entries.delete(key);
          }
        });
    }, wait);
  }

  /** Forgets the waiting tasks whose key starts with `prefix`. A task already running finishes. */
  cancel(prefix: string): void {
    for (const [key, entry] of this.#entries) {
      if (!key.startsWith(prefix)) continue;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = null;
      this.#entries.delete(key);
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.cancel('');
  }
}
