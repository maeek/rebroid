import { describe, it, expect, beforeEach, vi } from 'vitest';
import { previewFreshnessMs, ScreenPreviewCache } from './screen-preview-cache';

const preview = { webpBase64: 'AA==', width: 640, height: 360 };

describe('ScreenPreviewCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('takes one picture for all who ask at once or soon after, and a new one later', async () => {
    const cache = new ScreenPreviewCache();
    const take = vi.fn().mockResolvedValue(preview);

    await Promise.all([cache.read('a', take), cache.read('a', take)]);
    await vi.advanceTimersByTimeAsync(previewFreshnessMs - 1);
    expect(await cache.read('a', take)).toBe(preview);
    expect(take).toHaveBeenCalledTimes(1);

    await cache.read('b', take);
    expect(take).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    await cache.read('a', take);
    expect(take).toHaveBeenCalledTimes(3);
  });

  it('does not keep a failure', async () => {
    const cache = new ScreenPreviewCache();
    const take = vi
      .fn()
      .mockRejectedValueOnce(new Error('away'))
      .mockResolvedValue(preview);

    await expect(cache.read('a', take)).rejects.toThrow('away');
    expect(await cache.read('a', take)).toBe(preview);
  });
});
