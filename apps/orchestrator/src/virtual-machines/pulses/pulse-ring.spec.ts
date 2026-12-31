import { describe, it, expect } from 'vitest';
import { PULSE_SLOTS, PulseRing, type PulseSample } from './pulse-ring';

const sample = (at: number, busy: number, capacity = at): PulseSample => ({
  at,
  busy,
  capacity,
  memoryUsedBytes: 1,
  memoryTotalBytes: 4,
});

describe('PulseRing', () => {
  it('makes points from the second sample and keeps them evenly spaced', () => {
    const ring = new PulseRing();
    expect(ring.push(sample(0, 0))).toBe(false);
    expect(ring.push(sample(5_000, 2_500))).toBe(true);
    // Too close to the last point: waits for the next.
    expect(ring.push(sample(6_000, 3_000))).toBe(false);
    expect(ring.history(6_000)).toEqual({
      at: [5_000],
      cpu: [0.5],
      memory: [0.25],
    });
  });

  it('keeps the last two minutes in a fixed ring', () => {
    const ring = new PulseRing();
    for (let index = 0; index <= PULSE_SLOTS + 10; index += 1) {
      ring.push(sample(index * 5_000, index * 1_000));
    }
    const now = (PULSE_SLOTS + 10) * 5_000;
    const { at, cpu } = ring.history(now);
    expect(at).toHaveLength(PULSE_SLOTS);
    expect(at.at(-1)).toBe(now);
    expect(cpu.every((value) => value === 0.2)).toBe(true);
  });

  it('starts over after a gap or a counter reset, and drops stale points', () => {
    const ring = new PulseRing();
    ring.push(sample(0, 0));
    ring.push(sample(5_000, 1_000));
    ring.push(sample(60_000, 2_000));
    expect(ring.history(60_000).at).toEqual([]);
    ring.push(sample(65_000, 10));
    expect(ring.history(65_000).at).toEqual([]);
    ring.push(sample(70_000, 1_010));
    expect(ring.latest(70_000)?.cpu).toBe(0.2);
    expect(ring.latest(70_000 + 200_000)).toBeNull();
  });
});
