import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BrowserBackpressure } from './browser-backpressure';
import { consoleQueueLimits } from './console-queue-limit';

const { minBytes } = consoleQueueLimits;
const slowMs = 30_000;

const setup = () => {
  const source = { pause: vi.fn(), resume: vi.fn() };
  const onSlow = vi.fn();
  const onPaused = vi.fn();
  const flow = new BrowserBackpressure({ source, slowMs, onSlow, onPaused });
  return { flow, source, onSlow, onPaused };
};

describe('BrowserBackpressure', () => {
  beforeEach(() => vi.useFakeTimers());

  it('resumes the source when half is left, and says how long it waited', () => {
    const { flow, source, onPaused } = setup();
    flow.queued(minBytes + 2);
    vi.advanceTimersByTime(40);
    flow.taken(minBytes / 2 + 1);
    expect(source.resume).not.toHaveBeenCalled();
    flow.taken(1);
    expect(source.resume).toHaveBeenCalledTimes(1);
    expect(onPaused.mock.calls).toEqual([[40]]);
  });
});
