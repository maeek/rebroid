import { describe, it, expect } from 'vitest';
import { ConsoleQueueLimit, consoleQueueLimits } from './console-queue-limit';

const { minBytes, maxBytes } = consoleQueueLimits;

/** Drains `bytesPerMs` every 10 ms for this long, with the queue never empty. */
const drain = (
  limit: ConsoleQueueLimit,
  from: number,
  ms: number,
  bytesPerMs: number,
) => {
  for (let now = from + 10; now <= from + ms; now += 10) {
    limit.drained(bytesPerMs * 10, now);
  }
  return from + ms;
};

describe('ConsoleQueueLimit', () => {
  it('starts at the minimum', () => {
    expect(new ConsoleQueueLimit().bytes).toBe(minBytes);
  });

  it('settles at 250 ms of the rate the bytes drain at', () => {
    const limit = new ConsoleQueueLimit();
    limit.started(0);
    drain(limit, 0, 1_000, 1_250);
    expect(limit.bytes).toBe(1_250 * 250);
  });

  it('stays within the minimum and the maximum', () => {
    const slow = new ConsoleQueueLimit();
    slow.started(0);
    drain(slow, 0, 1_000, 1);
    expect(slow.bytes).toBe(minBytes);

    const fast = new ConsoleQueueLimit();
    fast.started(0);
    drain(fast, 0, 2_000, 1_000_000);
    expect(fast.bytes).toBe(maxBytes);
  });

  it('at most doubles with one measurement, so a first burst into buffers does not open it', () => {
    const limit = new ConsoleQueueLimit();
    limit.started(0);
    limit.drained(50_000_000, 100);
    expect(limit.bytes).toBe(2 * minBytes);
  });

  it('falls with the first slower measurement', () => {
    const limit = new ConsoleQueueLimit();
    limit.started(0);
    const now = drain(limit, 0, 2_000, 20_000);
    expect(limit.bytes).toBe(20_000 * 250);

    drain(limit, now, 100, 1_000);

    expect(limit.bytes).toBe(1_000 * 250);
  });

  it('does not count the time nothing was waiting', () => {
    const limit = new ConsoleQueueLimit();
    let now = 0;
    // 10 ms of draining a second, at 1,250 bytes per millisecond.
    for (let burst = 0; burst < 50; burst += 1) {
      limit.started(now);
      limit.drained(12_500, now + 10);
      now += 1_000;
    }
    expect(limit.bytes).toBe(1_250 * 250);
  });
});
