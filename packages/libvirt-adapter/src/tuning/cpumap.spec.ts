import { describe, it, expect } from 'vitest';
import { encodeCpumap, parseCpuset, splitCpumaps } from './cpumap';

describe('CPU bitmaps', () => {
  it('leaves out CPUs the host does not have', () => {
    expect([...encodeCpumap([1, 9, -1, 1.5], 4)]).toEqual([0b0000_0010]);
  });

  it('splits concatenated bitmaps and stops at the reported count', () => {
    const bytes = new Uint8Array([1, 0, 2, 0, 4, 0]);
    expect(splitCpumaps(bytes, 2, 2).map((map) => [...map])).toEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(splitCpumaps(bytes, 2, 5)).toHaveLength(3);
    expect(splitCpumaps(bytes, 0, 2)).toEqual([]);
  });
});

describe('CPU set text', () => {
  it.each(['', 'a', '3-1', '1-', '-1', '0-4294967295', '1,,2'])(
    'refuses %p',
    (text) => {
      expect(parseCpuset(text)).toBeNull();
    },
  );
});
