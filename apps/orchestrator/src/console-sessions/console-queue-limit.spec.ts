import { describe, it, expect } from 'vitest';
import { ConsoleQueueLimit } from './console-queue-limit';

describe('ConsoleQueueLimit', () => {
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
