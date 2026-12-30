export const updatePaceLimits = {
  /**
   * The next update is asked for this long before the connection is free. QEMU
   * looks for changes every 30 ms, and less often while nobody asks. A longer
   * one lets pictures wait on the way.
   */
  leadMs: 60,
  /** The same for video, whose next picture is ready as soon as it is asked for. */
  videoLeadMs: 20,
  /** An answer this much later than expected stops the updates until it comes. */
  overdueMs: 100,
  /** How much a measurement keeps of the ones before it. */
  memory: 0.75,
} as const;

const { overdueMs, memory } = updatePaceLimits;

interface SentUpdate {
  id: number;
  bytes: number;
  at: number;
  /** When the connection is expected to have carried it. */
  carriedAt: number;
}

/**
 * Decides when the next picture may follow the last ones. Pictures that wait on
 * the way are old when they arrive, so it keeps a slow connection busy without
 * a queue: from the answers of the viewer it learns the round trip and the
 * bytes a millisecond, drawing included, and lets the next picture go when the
 * last one is about to be through. On a fast connection that is always.
 */
export class UpdatePace {
  /** The most the viewer wants, or null for as many as the server draws. */
  updatesPerSecond: number | null = null;
  leadMs: number = updatePaceLimits.leadMs;
  #onTheWay: SentUpdate[] = [];
  /** When the next update is due at that rate. */
  #dueAt = 0;
  #bytes = 0;
  #busyMs = 0;
  #lastArrivalAt = -Infinity;
  /**
   * The shortest there was. A later one includes what the pictures took. When
   * the way itself gets longer, updates follow less closely, at worst one for
   * each answer.
   */
  #roundTripMs = Infinity;

  sent(id: number, bytes: number, now: number) {
    const startsAt = Math.max(now, this.#onTheWay.at(-1)?.carriedAt ?? now);
    const carriedAt = startsAt + this.#carryMs(bytes);
    this.#onTheWay.push({ id, bytes, at: now, carriedAt });
    if (this.updatesPerSecond === null) return;
    const betweenMs = 1_000 / this.updatesPerSecond;
    // One that came late lets the next follow sooner.
    this.#dueAt = Math.max(this.#dueAt + betweenMs, now);
  }

  /** How long the last answer took, with the pictures that waited before it. Null before the first. */
  delayMs: number | null = null;

  /**
   * The viewer answered: it has drawn this update and all before it. Returns
   * what arrived and how long it kept the connection busy.
   */
  arrived(id: number, now: number): { bytes: number; ms: number } | null {
    const index = this.#onTheWay.findIndex((update) => update.id === id);
    if (index === -1) return null;
    const done = this.#onTheWay.splice(0, index + 1);
    const first = done[0];
    const last = done[index];
    this.delayMs = now - last.at;
    this.#roundTripMs = Math.min(this.#roundTripMs, this.delayMs);
    // The connection was busy with it from its start, or since the answer before.
    const from = Math.max(first.at + this.#roundTripMs, this.#lastArrivalAt);
    const carried = done.reduce((sum, { bytes }) => sum + bytes, 0);
    this.#bytes = this.#bytes * memory + carried;
    const ms = Math.max(0, now - from);
    this.#busyMs = this.#busyMs * memory + ms;
    this.#lastArrivalAt = now;
    // What follows started when this one was through, not when it was expected to.
    let startsAt = now - this.#roundTripMs;
    for (const update of this.#onTheWay) {
      startsAt = Math.max(startsAt, update.at);
      startsAt += this.#carryMs(update.bytes);
      update.carriedAt = startsAt;
    }
    return { bytes: carried, ms };
  }

  /** How long to wait before the next update, or null to wait for an answer. */
  waitMs(now: number): number | null {
    const dueMs =
      this.updatesPerSecond === null ? 0 : this.#dueAt - this.leadMs - now;
    const [oldest] = this.#onTheWay;
    if (!oldest) return Math.max(0, Math.ceil(dueMs));
    // Nothing is known yet.
    if (this.#roundTripMs === Infinity) return null;
    if (now > oldest.carriedAt + this.#roundTripMs + overdueMs) return null;
    const last = this.#onTheWay[this.#onTheWay.length - 1];
    const roomMs = last.carriedAt - this.leadMs - now;
    return Math.max(0, Math.ceil(dueMs), Math.ceil(roomMs));
  }

  #carryMs(bytes: number) {
    return this.#bytes === 0 ? 0 : (bytes * this.#busyMs) / this.#bytes;
  }
}
