import { describe, it, expect } from 'vitest';
import { diskLevel, diskSpaceInGb, minimumFreeBytes } from './host-disk-space';

const gib = 1024 ** 3;

describe('the minimum of free disk space', () => {
  it.each([
    [40, 2],
    [200, 10],
    [2_000, 10],
  ])('of a disk with %i GiB is %i GiB', (total, minimum) => {
    expect(minimumFreeBytes(total * gib, null)).toBeCloseTo(minimum * gib);
  });

  it('is the number the deployment sets, whatever the size of the disk', () => {
    expect(minimumFreeBytes(40 * gib, 25)).toBe(25 * gib);
    expect(minimumFreeBytes(40 * gib, 0)).toBe(0);
  });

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

  it('never rounds too little space up to the minimum', () => {
    expect(
      diskSpaceInGb({ freeBytes: 9.99 * gib, minimumBytes: 10 * gib }),
    ).toEqual({ freeGb: 9.9, minimumGb: 10 });
  });
});
