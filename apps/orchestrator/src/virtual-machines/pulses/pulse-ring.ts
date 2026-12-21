/** Samples a ring keeps: two minutes at one every five seconds. */
export const PULSE_SLOTS = 24;
/** How often lingering hosts are sampled, and the spacing of a ring's points. */
export const PULSE_STEP_MS = 5_000;
/** Samples closer than this to the last point only wait for the next one, so points stay evenly spaced. */
const MIN_STEP_MS = 4_500;
/** How long a ring's points stay worth showing. */
const PULSE_WINDOW_MS = PULSE_SLOTS * PULSE_STEP_MS;

/** One reading of cumulative counters: busy CPU time over the CPU time that passed. */
export interface PulseSample {
  at: number;
  /** Cumulative busy CPU time, in any unit `capacity` shares. */
  busy: number;
  /** Cumulative CPU time that could have been spent, in the same unit. */
  capacity: number;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
}

export interface PulsePoint {
  at: number;
  /** Share of CPU busy since the previous point, 0 to 1. */
  cpu: number;
  /** Share of memory in use, 0 to 1; null when unknown. */
  memory: number | null;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The last two minutes of one machine or host, in fixed typed arrays: about
 * 400 bytes however long it lives. CPU is stored as a share of the interval
 * between points, computed once here rather than by every viewer.
 */
export class PulseRing {
  private readonly at = new Float64Array(PULSE_SLOTS);
  private readonly cpu = new Float32Array(PULSE_SLOTS);
  /** NaN where memory is unknown. */
  private readonly memory = new Float32Array(PULSE_SLOTS);
  private head = 0;
  private count = 0;
  private base: PulseSample | null = null;
  memoryUsedBytes: number | null = null;
  memoryTotalBytes: number | null = null;

  /** When the last sample came in, point or not; 0 before the first. */
  get sampledAt() {
    return this.base?.at ?? 0;
  }

  /**
   * Adds a sample. The first, and the first after a gap or a counter reset,
   * only becomes the baseline. True when it made a new point.
   */
  push(sample: PulseSample): boolean {
    const base = this.base;
    if (base && sample.at - base.at < MIN_STEP_MS && sample.at >= base.at) {
      return false;
    }
    this.memoryUsedBytes = sample.memoryUsedBytes;
    this.memoryTotalBytes = sample.memoryTotalBytes;
    this.base = sample;
    if (!base) return false;
    if (sample.at - base.at > PULSE_STEP_MS * 3) {
      // Nobody sampled for a while: the old points no longer join up.
      this.count = 0;
      return false;
    }
    const capacity = sample.capacity - base.capacity;
    const busy = sample.busy - base.busy;
    if (!(capacity > 0) || busy < 0) return false;
    const { memoryUsedBytes: used, memoryTotalBytes: total } = sample;
    this.at[this.head] = sample.at;
    this.cpu[this.head] = clamp(busy / capacity);
    this.memory[this.head] = used !== null && total ? clamp(used / total) : NaN;
    this.head = (this.head + 1) % PULSE_SLOTS;
    this.count = Math.min(PULSE_SLOTS, this.count + 1);
    return true;
  }

  /** The newest point, if it is still within the window. */
  latest(now: number): PulsePoint | null {
    if (this.count === 0) return null;
    return this.pointAt((this.head + PULSE_SLOTS - 1) % PULSE_SLOTS, now);
  }

  /** The points within the window, oldest first, as parallel arrays. */
  history(now: number) {
    const at: number[] = [];
    const cpu: number[] = [];
    const memory: (number | null)[] = [];
    for (let index = 0; index < this.count; index += 1) {
      const slot = (this.head + PULSE_SLOTS - this.count + index) % PULSE_SLOTS;
      const point = this.pointAt(slot, now);
      if (!point) continue;
      at.push(point.at);
      cpu.push(point.cpu);
      memory.push(point.memory);
    }
    return { at, cpu, memory };
  }

  private pointAt(slot: number, now: number): PulsePoint | null {
    const at = this.at[slot];
    if (now - at > PULSE_WINDOW_MS) return null;
    const memory = this.memory[slot];
    return {
      at,
      cpu: Math.round(this.cpu[slot] * 1000) / 1000,
      memory: Number.isNaN(memory) ? null : Math.round(memory * 1000) / 1000,
    };
  }
}
