import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/** libvirtd allows 5 concurrent calls per client by default; stay one under. */
const MAX_IN_FLIGHT_PER_CONNECTION = 4;

/**
 * How long an aborted call keeps its slot. The protocol cannot cancel a call
 * and the client reports nothing when the daemon finally answers, so the slot
 * stays taken for the longest deadline of a call (30 s) or until the
 * connection closes.
 */
const ABORTED_CALL_HOLD_MS = 30_000;

export type PoolTask<T> = (
  client: LibvirtClient,
  signal: AbortSignal,
) => Promise<T>;

interface Slot {
  client: LibvirtClient | null;
  opening: Promise<LibvirtClient> | null;
  inFlight: number;
}

interface Entry {
  task: PoolTask<unknown>;
  signal: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  running: boolean;
  /** Aborted while the task was running: the daemon may still be working. */
  abortedRunning: boolean;
  done: boolean;
  onAbort: () => void;
}

export interface CallPoolOptions {
  /** Connections in the pool. Opened on first use unless `initial` holds them. */
  size: number;
  maxInFlight?: number;
  /** How long a call that was aborted while running keeps its slot. */
  abortedHoldMs?: number;
  /** Opens one more connection. May reject; the next call tries again. */
  open: () => Promise<LibvirtClient>;
  /** Already open clients that take the first slots. */
  initial?: readonly LibvirtClient[];
  /** Called after in-flight or queue depth changed. */
  onChange?: (stats: PoolStats) => void;
}

export interface PoolStats {
  inFlight: number;
  queued: number;
}

/**
 * Runs tasks on a fixed set of connections. Each connection carries at most
 * `maxInFlight` tasks at once; a task goes to the least busy one, and the
 * rest wait in one FIFO queue. A task's `signal` covers its whole life,
 * queue time included: aborting it removes it from the queue or, once
 * running, stops waiting for it at once. A slot stays taken while a call may
 * still run in the daemon, because libvirt cannot cancel a call: until the
 * task settles and, when it was aborted while running, until
 * `abortedHoldMs` passed or its connection closed. So a hung QEMU cannot push
 * a connection past `maxInFlight`.
 */
export class CallPool {
  readonly #slots: Slot[];
  readonly #maxInFlight: number;
  readonly #abortedHoldMs: number;
  readonly #holds = new Set<() => void>();
  #idleWaiters: (() => void)[] = [];
  readonly #open: () => Promise<LibvirtClient>;
  readonly #onChange: ((stats: PoolStats) => void) | undefined;
  readonly #queue: Entry[] = [];
  #closed = false;

  constructor(options: CallPoolOptions) {
    this.#maxInFlight = options.maxInFlight ?? MAX_IN_FLIGHT_PER_CONNECTION;
    this.#abortedHoldMs = options.abortedHoldMs ?? ABORTED_CALL_HOLD_MS;
    this.#open = options.open;
    this.#onChange = options.onChange;
    this.#slots = Array.from({ length: options.size }, (_, index) => {
      const slot: Slot = { client: null, opening: null, inFlight: 0 };
      const initial = options.initial?.[index];
      if (initial) this.#attach(slot, initial);
      return slot;
    });
  }

  stats(): PoolStats {
    return {
      inFlight: this.#slots.reduce((sum, slot) => sum + slot.inFlight, 0),
      queued: this.#queue.length,
    };
  }

  /** Opens every connection that is not open yet, ignoring failures. */
  warm(): void {
    for (const slot of this.#slots) {
      if (!slot.client) void this.#openSlot(slot).catch(() => undefined);
    }
  }

  run<T>(task: PoolTask<T>, signal: AbortSignal): Promise<T> {
    if (this.#closed) {
      return Promise.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
      const entry: Entry = {
        task: task as PoolTask<unknown>,
        signal,
        resolve: resolve as (value: unknown) => void,
        reject,
        running: false,
        abortedRunning: false,
        done: false,
        onAbort: () => {
          if (entry.running) entry.abortedRunning = true;
          if (!entry.running) {
            const index = this.#queue.indexOf(entry);
            if (index >= 0) this.#queue.splice(index, 1);
          }
          this.#finish(entry, () => reject(signal.reason));
          this.#changed();
        },
      };
      signal.addEventListener('abort', entry.onAbort, { once: true });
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
    for (const release of [...this.#holds]) release();
    for (const entry of this.#queue.splice(0)) {
      this.#finish(entry, () =>
        entry.reject(new LibvirtAdapterError('HostUnavailable')),
      );
    }
    this.#changed();
    if (options.graceMs) await this.#untilIdle(options.graceMs);
    await Promise.all(
      this.#slots.map(async (slot) => {
        const client = slot.client ?? (await slot.opening?.catch(() => null));
        slot.client = null;
        await client?.close().catch(() => undefined);
      }),
    );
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

  /** Waits out the hold of an aborted call: its time, the connection's end or the pool's close. */
  #hold(slot: Slot): Promise<void> {
    return new Promise<void>((resolve) => {
      const release = () => {
        clearTimeout(timer);
        this.#holds.delete(release);
        resolve();
      };
      const timer = setTimeout(release, this.#abortedHoldMs);
      timer.unref();
      this.#holds.add(release);
      void slot.client?.closed.then(release);
    });
  }

  #finish(entry: Entry, settle: () => void) {
    if (entry.done) return;
    entry.done = true;
    entry.signal.removeEventListener('abort', entry.onAbort);
    settle();
  }

  #changed() {
    this.#onChange?.(this.stats());
  }

  #attach(slot: Slot, client: LibvirtClient) {
    slot.client = client;
    void client.closed.then(() => {
      if (slot.client === client) slot.client = null;
    });
  }

  #pick(): Slot | undefined {
    let best: Slot | undefined;
    for (const slot of this.#slots) {
      if (slot.inFlight >= this.#maxInFlight) continue;
      if (
        !best ||
        slot.inFlight < best.inFlight ||
        (slot.inFlight === best.inFlight && slot.client && !best.client)
      ) {
        best = slot;
      }
    }
    return best;
  }

  #drain() {
    for (
      let slot = this.#pick();
      slot && this.#queue.length > 0;
      slot = this.#pick()
    ) {
      const entry = this.#queue.shift();
      if (entry) this.#dispatch(slot, entry);
    }
  }

  #dispatch(slot: Slot, entry: Entry) {
    entry.running = true;
    slot.inFlight += 1;
    const run = async () => {
      const client = slot.client ?? (await this.#openSlot(slot));
      if (entry.signal.aborted) throw entry.signal.reason;
      return entry.task(client, entry.signal);
    };
    run()
      .then(
        (value) => {
          this.#finish(entry, () => entry.resolve(value));
        },
        (error: unknown) => {
          this.#finish(entry, () => entry.reject(error));
          return entry.abortedRunning && this.#abortedHoldMs > 0
            ? this.#hold(slot)
            : undefined;
        },
      )
      .finally(() => {
        slot.inFlight -= 1;
        this.#drain();
        this.#changed();
        if (this.stats().inFlight === 0) {
          for (const done of this.#idleWaiters.splice(0)) done();
        }
      });
  }

  #openSlot(slot: Slot): Promise<LibvirtClient> {
    slot.opening ??= this.#open()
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
