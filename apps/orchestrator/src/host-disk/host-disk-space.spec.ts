import { describe, it, expect } from 'vitest';
import { diskLevel } from './host-disk-space';

const gib = 1024 ** 3;

describe('the minimum of free disk space', () => {
  it.each([
    [20, 'ok'],
    [19.9, 'low'],
    [10, 'low'],
    [9.9, 'short'],
    [0, 'short'],
  ])('of 10 GiB makes %f GiB %s', (free, level) => {
    expect(diskLevel({ freeBytes: free * gib, minimumBytes: 10 * gib })).toBe(
      level,
    );
  });
});
