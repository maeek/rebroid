const MIN_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
/** A connection that stayed up this long starts the next backoff from the beginning. */
export const STABLE_CONNECTION_MS = 30_000;

/**
 * The wait before reconnect attempt `attempt` (0 for the first retry):
 * 1 s doubling to 30 s, spread by up to 20 percent either way so hosts that
 * fail together do not retry together. Always within 1 s to 30 s.
 * `random` returns a number in [0, 1).
 */
export const reconnectDelayMs = (
  attempt: number,
  random: () => number = Math.random,
): number => {
  const base = Math.min(
    MAX_RECONNECT_DELAY_MS,
    MIN_RECONNECT_DELAY_MS * 2 ** Math.min(attempt, 10),
  );
  const jittered = base * (0.8 + random() * 0.4);
  return Math.round(
    Math.min(
      MAX_RECONNECT_DELAY_MS,
      Math.max(MIN_RECONNECT_DELAY_MS, jittered),
    ),
  );
};
