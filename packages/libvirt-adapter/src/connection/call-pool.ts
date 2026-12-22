import { callsAnswered, type LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/** How long a pool is full without a break before `onFull` names who holds it. */
const FULL_REPORT_MS = 60_000;

export type PoolTask<T> = (
  client: LibvirtClient,
  signal: AbortSignal,
) => Promise<T>;

interface Slot {
  client: LibvirtClient | null;
  opening: Promise<LibvirtClient> | null;
  running: Set<Entry>;
}

interface Entry {
  subject: string | undefined;
  run(client: LibvirtClient): Promise<void>;
  reject(error: unknown): void;
  /** The task's own signal, by which its calls are told apart from others. */
  calls: AbortController;
}

export interface CallPoolLimits {
  /** Connections in the pool. Opened on first use unless `initial` holds them. */
  connections: number;
  /** Tasks one connection carries at once. */
  perConnection: number;
  /** Runs at most one task per subject at a time. */
  onePerSubject: boolean;
}

export interface CallPoolOptions extends CallPoolLimits {
  /** Opens one more connection. May reject; the next call tries again. */
  open: () => Promise<LibvirtClient>;
  /** Already open clients that take the first slots. */
  initial?: readonly LibvirtClient[];
  /** Called after in-flight or queue depth changed. */
  onChange?: (stats: PoolStats) => void;
  /** Called with the subjects that hold the pool, once a minute while it stays full. */
  onFull?: (subjects: string[]) => void;
}

export interface PoolStats {
  inFlight: number;
  queued: number;
}

/**
 * Runs tasks on a fixed set of connections. A task goes to the least busy
 * connection; the rest wait in one FIFO queue, where a task whose subject is
 * busy does not hold back the ones behind it. A task's `signal` covers its
 * whole life, queue time included: aborting it removes it from the queue or,
 * once running, stops waiting for it at once.
 *
 * The room a task took is free again when the daemon has answered every call
 * of it, not when its caller gave up: libvirt cannot cancel a call, and the
 * daemon counts one that hangs against the connection.
 */
export class CallPool {
  readonly #options: CallPoolOptions;
  readonly #slots: Slot[];
  readonly #queue: Entry[] = [];
  #idleWaiters: (() => void)[] = [];
  #fullTimer: NodeJS.Timeout | null = null;
  #closed = false;

  constructor(options: CallPoolOptions) {
    this.#options = options;
    this.#slots = Array.from({ length: options.connections }, (_, index) => {
      const slot: Slot = { client: null, opening: null, running: new Set() };
      const initial = options.initial?.[index];
      if (initial) this.#attach(slot, initial);
      return slot;
    });
  }

  stats(): PoolStats {
    return { inFlight: this.#running().length, queued: this.#queue.length };
  }

  /** Opens every connection that is not open yet, ignoring failures. */
  warm(): void {
    for (const slot of this.#slots) {
      if (!slot.client) void this.#openSlot(slot).catch(() => undefined);
    }
  }

  run<T>(
    task: PoolTask<T>,
    { signal, subject }: { signal: AbortSignal; subject?: string },
  ): Promise<T> {
    if (this.#closed) {
      return Promise.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
      const calls = new AbortController();
      const onAbort = () => {
        const index = this.#queue.indexOf(entry);
        if (index >= 0) this.#queue.splice(index, 1);
        calls.abort(signal.reason);
        reject(signal.reason);
        this.#changed();
      };
      const entry: Entry = {
        subject,
        calls,
        run: async (client) => {
          try {
            calls.signal.throwIfAborted();
            resolve(await task(client, calls.signal));
          } finally {
            signal.removeEventListener('abort', onAbort);
          }
        },
        reject: (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.#queue.push(entry);
      this.#drain();
      this.#changed();
    });
  }

  /**
   * Refuses new tasks, fails the queued ones and closes every connection.
   * With `graceMs` the tasks already running get that long to finish first.
   */
  async close(options: { graceMs?: number } = {}): Promise<void> {
    this.#closed = true;
    for (const entry of this.#queue.splice(0)) {
      entry.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    this.#changed();
    if (options.graceMs) await this.#untilIdle(options.graceMs);
    if (this.#fullTimer) clearInterval(this.#fullTimer);
    await Promise.all(
      this.#slots.map(async (slot) => {
        const client = slot.client ?? (await slot.opening?.catch(() => null));
        slot.client = null;
        await client?.close().catch(() => undefined);
      }),
    );
  }

  #running(): Entry[] {
    return this.#slots.flatMap((slot) => [...slot.running]);
  }

  #untilIdle(graceMs: number): Promise<void> {
    if (this.stats().inFlight === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, graceMs);
      timer.unref();
      this.#idleWaiters.push(done);
    });
  }

  #changed() {
    this.#options.onChange?.(this.stats());
    const { connections, perConnection, onFull } = this.#options;
    const full = this.stats().inFlight >= connections * perConnection;
    if (!full && this.#fullTimer) {
      clearInterval(this.#fullTimer);
      this.#fullTimer = null;
    }
    if (full && onFull && !this.#closed) {
      this.#fullTimer ??= setInterval(
        () => onFull(this.#running().flatMap(({ subject }) => subject ?? [])),
        FULL_REPORT_MS,
      ).unref();
    }
  }

  #attach(slot: Slot, client: LibvirtClient) {
    slot.client = client;
    void client.closed.then(() => {
      if (slot.client === client) slot.client = null;
    });
  }

  /** The least busy connection with room; an open one wins a tie. */
  #pick(): Slot | undefined {
    let best: Slot | undefined;
    for (const slot of this.#slots) {
      if (slot.running.size >= this.#options.perConnection) continue;
      if (
        !best ||
        slot.running.size < best.running.size ||
        (slot.running.size === best.running.size && slot.client && !best.client)
      ) {
        best = slot;
      }
    }
    return best;
  }

  #subjectBusy(entry: Entry): boolean {
    return (
      this.#options.onePerSubject &&
      this.#running().some(({ subject }) => subject === entry.subject)
    );
  }

  #drain() {
    for (const entry of [...this.#queue]) {
      const slot = this.#pick();
      if (!slot) return;
      if (this.#subjectBusy(entry)) continue;
      this.#queue.splice(this.#queue.indexOf(entry), 1);
      void this.#dispatch(slot, entry);
    }
  }

  async #dispatch(slot: Slot, entry: Entry): Promise<void> {
    slot.running.add(entry);
    try {
      await entry.run(slot.client ?? (await this.#openSlot(slot)));
    } catch (error) {
      entry.reject(error);
    }
    await callsAnswered(entry.calls.signal);
    slot.running.delete(entry);
    this.#drain();
    this.#changed();
    if (this.stats().inFlight === 0) {
      for (const done of this.#idleWaiters.splice(0)) done();
    }
  }

  #openSlot(slot: Slot): Promise<LibvirtClient> {
    slot.opening ??= this.#options
      .open()
      .then(async (client) => {
        if (this.#closed) {
          await client.close().catch(() => undefined);
          throw new LibvirtAdapterError('HostUnavailable');
        }
        this.#attach(slot, client);
        return client;
      })
      .finally(() => {
        slot.opening = null;
      });
    return slot.opening;
  }
}
