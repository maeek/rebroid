import { setTimeout as delay } from "node:timers/promises";

const MAX_DELAY_MS = 30_000;

/** 1, 2, 4 ... 30 s for the first, second, third ... failure in a row. */
export const backoffMs = (failures: number): number =>
  Math.min(1_000 * 2 ** (failures - 1), MAX_DELAY_MS);

/** Resolves after `ms`, or at once when `signal` aborts. */
export const pause = async (ms: number, signal: AbortSignal): Promise<void> => {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    // Aborted.
  }
};
