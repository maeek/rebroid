import { describe, it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { EngineEvents } from './engine-events';

const flush = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

function setup() {
  const streams: PassThrough[] = [];
  const open = vi.fn((signal: AbortSignal) => {
    const stream = new PassThrough();
    signal.addEventListener('abort', () => stream.destroy(), { once: true });
    streams.push(stream);
    return Promise.resolve(stream);
  });
  const logger = { log: vi.fn(), warn: vi.fn() };
  const events = new EngineEvents(open, logger);
  const send = (event: object) =>
    streams.at(-1)?.write(`${JSON.stringify(event)}\n`);
  return { events, open, streams, logger, send };
}

describe(EngineEvents.name, () => {
  it('starts a new epoch on reconnect and backs off while Docker refuses the stream', async () => {
    vi.useFakeTimers();
    const { events, open, streams, logger } = setup();
    events.start();
    await flush();
    const first = events.version(['container']);

    streams[0].end();
    await vi.advanceTimersByTimeAsync(0);
    expect(events.version(['container'])).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);

    open.mockRejectedValueOnce(new Error('connect ENOENT'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(open).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(open).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(3);

    const resumed = events.version(['container']);
    expect(resumed).not.toBeNull();
    expect(resumed).not.toBe(first);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledTimes(1);

    events.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(open).toHaveBeenCalledTimes(3);
    expect(events.version(['container'])).toBeNull();
  });

  it('keeps the new stream when the stopped one ends late', async () => {
    vi.useFakeTimers();
    const { events, open } = setup();
    const late = new PassThrough();
    open.mockResolvedValueOnce(late);
    events.start();
    await flush();
    const before = events.version(['container']);

    events.stop();
    events.start();
    await flush();
    const after = events.version(['container']);
    expect(after).not.toBeNull();
    expect(after).not.toBe(before);

    late.end();
    late.resume();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(late.destroyed).toBe(true);
    expect(events.version(['container'])).toBe(after);
    expect(open).toHaveBeenCalledTimes(2);
    events.stop();
  });
});
