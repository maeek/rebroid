import { abortable } from '../connection/abortable';

/**
 * One value per key that many readers share: a read is answered from a value
 * younger than `ttlMs`, joins the read already running for its key, or starts
 * one. A reader's abort signal only ends its own wait. Failures are not kept.
 */
export class SharedRead<Key, Value> {
  readonly #values = new Map<Key, { at: number; value: Value }>();
  readonly #running = new Map<Key, Promise<Value>>();

  constructor(
    private readonly ttlMs: number,
    private readonly read: (key: Key) => Promise<Value>,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get(key: Key, signal?: AbortSignal): Promise<Value> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const kept = this.#values.get(key);
    if (kept && this.now() - kept.at < this.ttlMs) {
      return Promise.resolve(kept.value);
    }
    let running = this.#running.get(key);
    if (!running) {
      running = this.read(key)
        .then((value) => {
          const at = this.now();
          for (const [other, kept] of this.#values) {
            if (at - kept.at >= this.ttlMs) this.#values.delete(other);
          }
          this.#values.set(key, { at, value });
          return value;
        })
        .finally(() => this.#running.delete(key));
      // Every reader may have stopped waiting by the time the read fails.
      running.catch(() => undefined);
      this.#running.set(key, running);
    }
    return signal ? abortable(running, signal) : running;
  }

  /** Forgets the kept value of a key. */
  forget(key: Key) {
    this.#values.delete(key);
  }
}
