import { describe, it, expect } from 'vitest';
import { numberInRange } from './number-range';

describe('numberInRange', () => {
  it('clamps numbers into an integer range', () => {
    expect(numberInRange('120', 10, 60, 300)).toBe(120);
    expect(numberInRange(12.9, 10, 0, 100)).toBe(12);
    expect(numberInRange('invalid', 10, 0, 100)).toBe(10);
    expect(numberInRange(999, 10, 0, 100)).toBe(100);
  });
});
