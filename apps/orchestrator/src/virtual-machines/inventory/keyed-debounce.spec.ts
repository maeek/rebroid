import { describe, it, expect, beforeEach, vi } from 'vitest';
import { KeyedDebounce } from './keyed-debounce';

beforeEach(() => vi.useFakeTimers());

describe('KeyedDebounce', () => {
  const make = () => {
    const errors: [string, unknown][] = [];
    const debounce = new KeyedDebounce(100, 300, (key, error) =>
      errors.push([key, error]),
    );
    return { debounce, errors };
  };

  it('runs at most max-wait after the first request under a steady stream', async () => {
    const { debounce } = make();
    const task = vi.fn(async () => undefined);
    for (let elapsed = 0; elapsed < 300; elapsed += 50) {
      debounce.schedule('a', task);
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('cancels waiting tasks by key prefix, and nothing runs after dispose', async () => {
    const { debounce } = make();
    const kept = vi.fn(async () => undefined);
    const dropped = vi.fn(async () => undefined);
    debounce.schedule('h1/a', dropped);
    debounce.schedule('h2/a', kept);
    debounce.cancel('h1/');
    await vi.advanceTimersByTimeAsync(100);
    expect(dropped).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);

    debounce.schedule('h2/b', kept);
    debounce.dispose();
    await vi.advanceTimersByTimeAsync(200);
    expect(kept).toHaveBeenCalledTimes(1);
  });
});
