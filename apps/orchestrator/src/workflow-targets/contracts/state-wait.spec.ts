import { describe, it, expect, beforeEach, vi } from 'vitest';
import { type StateWait, waitUntilReached } from './state-wait';

const wait = (options: Partial<StateWait> = {}) => {
  const look = vi.fn(async () => false);
  const result = waitUntilReached({
    label: 'the machine to run',
    timeoutMs: 10_000,
    lookIntervalMs: 2_000,
    look,
    ...options,
  });
  result.catch(() => undefined);
  return { look, result };
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('waiting for a state', () => {
  beforeEach(() => vi.useFakeTimers());

  it('looks at each interval until the state is reached', async () => {
    const { look, result } = wait();
    await pass(2_000);
    look.mockResolvedValue(true);
    await pass(1_999);
    expect(look).toHaveBeenCalledTimes(2);
    await pass(1);
    await result;
    expect(look).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('looks sooner after a change, also one that came while it looked', async () => {
    let change = () => {};
    const stop = vi.fn();
    const look = vi
      .fn<() => Promise<boolean>>()
      .mockImplementationOnce(async () => {
        change();
        return false;
      })
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);
    const { result } = wait({
      look,
      listen: (lookSooner) => {
        change = lookSooner;
        return stop;
      },
    });
    await pass(0);
    expect(look).toHaveBeenCalledTimes(2);
    change();
    await result;
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('gives up at its limit, also during a look that hangs', async () => {
    const { result } = wait({ look: () => new Promise(() => {}) });
    await pass(10_000);
    await expect(result).rejects.toMatchObject({
      message: 'Timed out waiting for the machine to run.',
      outcome: 'failed',
      timedOut: true,
    });
  });

  it('ends with the reason of a canceled run and with a look that fails', async () => {
    const run = new AbortController();
    const { result } = wait({ signal: run.signal });
    await pass(0);
    run.abort(new Error('canceled'));
    await expect(result).rejects.toThrow('canceled');

    const failed = wait({
      look: async () => Promise.reject(new Error('gone')),
    });
    await expect(failed.result).rejects.toThrow('gone');
    expect(vi.getTimerCount()).toBe(0);
  });
});
