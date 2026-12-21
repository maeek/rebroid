import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/**
 * libvirtd runs 5 calls per client at once by default (`max_client_requests`)
 * and stops reading from a client that has reached it, keepalive included. So
 * calls that can take long stay one under on every connection.
 */
const MAX_IN_FLIGHT_PER_CONNECTION = 4;

/**
 * Reads the daemon answers at once may queue this deep on a connection. The
 * daemon still runs 5 at a time, but the next ones are already in its socket,
 * so a burst costs one round trip instead of one per 4 calls.
 */
const MAX_READS_IN_FLIGHT_PER_CONNECTION = 32;

/**
 * `read` is a call the daemon answers from its own state; `lifecycle` is
 * everything that can take long, such as a call that waits for QEMU.
 */
export type PoolTaskKind = 'read' | 'lifecycle';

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
  /** Lifecycle tasks running. */
  inFlight: number;
  /** Read tasks running. */
  reads: number;
}

interface Entry {
  task: PoolTask<unknown>;
  kind: PoolTaskKind;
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
  /** Lifecycle tasks one connection carries at once. */
  maxInFlight?: number;
  /** Read tasks one connection carries at once. */
  maxReadsInFlight?: number;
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
 * `maxInFlight` lifecycle tasks and `maxReadsInFlight` read tasks at once; a
 * task goes to the least busy connection, and the rest wait in one FIFO queue,
 * where a kind that has no room does not hold back the other. A task's
 * `signal` covers its whole life,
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
  readonly #maxReads: number;
  readonly #abortedHoldMs: number;
  readonly #holds = new Set<() => void>();
  #idleWaiters: (() => void)[] = [];
  readonly #open: () => Promise<LibvirtClient>;
  readonly #onChange: ((stats: PoolStats) => void) | undefined;
  readonly #queue: Entry[] = [];
  #closed = false;

  constructor(options: CallPoolOptions) {
    this.#maxInFlight = options.maxInFlight ?? MAX_IN_FLIGHT_PER_CONNECTION;
    this.#maxReads =
      options.maxReadsInFlight ?? MAX_READS_IN_FLIGHT_PER_CONNECTION;
    this.#abortedHoldMs = options.abortedHoldMs ?? ABORTED_CALL_HOLD_MS;
    this.#open = options.open;
    this.#onChange = options.onChange;
    this.#slots = Array.from({ length: options.size }, (_, index) => {
      const slot: Slot = { client: null, opening: null, inFlight: 0, reads: 0 };
      const initial = options.initial?.[index];
      if (initial) this.#attach(slot, initial);
      return slot;
    });
  }

  stats(): PoolStats {
    return {
      inFlight: this.#slots.reduce(
        (sum, slot) => sum + slot.inFlight + slot.reads,
        0,
      ),
      queued: this.#queue.length,
    };
  }

  /** Opens every connection that is not open yet, ignoring failures. */
  warm(): void {
    for (const slot of this.#slots) {
      if (!slot.client) void this.#openSlot(slot).catch(() => undefined);
    }
  }

  run<T>(
    task: PoolTask<T>,
    signal: AbortSignal,
    kind: PoolTaskKind = 'lifecycle',
  ): Promise<T> {
    if (this.#closed) {
      return Promise.reject(new LibvirtAdapterError('HostUnavailable'));
    }
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
      const entry: Entry = {
        task: task as PoolTask<unknown>,
        kind,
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

  /** The least busy connection with room for a task of `kind`; an open one wins a tie. */
  #pick(kind: PoolTaskKind): Slot | undefined {
    let best: Slot | undefined;
    for (const slot of this.#slots) {
      const full =
        kind === 'read'
          ? slot.reads >= this.#maxReads
          : slot.inFlight >= this.#maxInFlight;
      if (full) continue;
      if (!best) {
        best = slot;
        continue;
      }
      const load = slot.inFlight + slot.reads;
      const bestLoad = best.inFlight + best.reads;
      if (
        load < bestLoad ||
        (load === bestLoad && slot.client && !best.client)
      ) {
        best = slot;
      }
    }
    return best;
  }

  #drain() {
    const full = new Set<PoolTaskKind>();
    let index = 0;
    while (index < this.#queue.length && full.size < 2) {
      const entry = this.#queue[index];
      const slot = full.has(entry.kind) ? undefined : this.#pick(entry.kind);
      if (!slot) {
        full.add(entry.kind);
        index += 1;
        continue;
      }
      this.#queue.splice(index, 1);
      this.#dispatch(slot, entry);
    }
  }

  #dispatch(slot: Slot, entry: Entry) {
    entry.running = true;
    const count = entry.kind === 'read' ? 'reads' : 'inFlight';
    slot[count] += 1;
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
        slot[count] -= 1;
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
