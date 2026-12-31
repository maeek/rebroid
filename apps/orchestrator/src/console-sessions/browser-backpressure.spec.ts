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

  it('pauses the source once more waits than may, and only once', () => {
    const { flow, source } = setup();
    flow.queued(minBytes);
    expect(source.pause).not.toHaveBeenCalled();
    flow.queued(1);
    flow.queued(1);
    expect(source.pause).toHaveBeenCalledTimes(1);
  });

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

  it('is slow only after a whole pause in which the browser took nothing', () => {
    const { flow, onSlow } = setup();
    flow.queued(minBytes * 4);
    vi.advanceTimersByTime(slowMs - 1);
    flow.taken(1);
    vi.advanceTimersByTime(slowMs - 1);
    expect(onSlow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSlow).toHaveBeenCalledTimes(1);
  });

  it('ends a pause without resuming the source when the session ends', () => {
    const { flow, source, onSlow, onPaused } = setup();
    flow.stop();
    expect(onPaused).not.toHaveBeenCalled();
    flow.queued(minBytes + 1);
    flow.stop();
    flow.stop();
    vi.advanceTimersByTime(slowMs);
    expect(onPaused).toHaveBeenCalledTimes(1);
    expect(onSlow).not.toHaveBeenCalled();
    expect(source.resume).not.toHaveBeenCalled();
  });
});
