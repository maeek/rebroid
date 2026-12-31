import { describe, it, expect } from 'vitest';
import {
  cpumapLength,
  decodeCpumap,
  encodeCpumap,
  formatCpuset,
  parseCpuset,
  splitCpumaps,
} from './cpumap';

describe('CPU bitmaps', () => {
  it('sizes a bitmap to whole bytes', () => {
    expect(cpumapLength(1)).toBe(1);
    expect(cpumapLength(8)).toBe(1);
    expect(cpumapLength(9)).toBe(2);
    expect(cpumapLength(0)).toBe(1);
  });

  it('sets bit N of byte N/8, least significant bit first', () => {
    expect([...encodeCpumap([0, 3, 8, 15], 16)]).toEqual([
      0b0000_1001, 0b1000_0001,
    ]);
  });

  it('leaves out CPUs the host does not have', () => {
    expect([...encodeCpumap([1, 9, -1, 1.5], 4)]).toEqual([0b0000_0010]);
  });

  it('decodes a bitmap to ascending CPUs, ignoring bits beyond the host', () => {
    const map = new Uint8Array([0b1111_0001, 0b0000_0001]);
    expect(decodeCpumap(map)).toEqual([0, 4, 5, 6, 7, 8]);
    expect(decodeCpumap(map, 6)).toEqual([0, 4, 5]);
  });

  it('round-trips through encoding', () => {
    const cpus = [2, 5, 11, 12, 13];
    expect(decodeCpumap(encodeCpumap(cpus, 14), 14)).toEqual(cpus);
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
  it.each([
    ['0-3,6', [0, 1, 2, 3, 6]],
    ['5', [5]],
    ['0-7,^2,^4-5', [0, 1, 3, 6, 7]],
    [' 1 , 3-4 ', [1, 3, 4]],
    ['3,1,3', [1, 3]],
  ])('parses %s', (text, cpus) => {
    expect(parseCpuset(text)).toEqual(cpus);
  });

  it.each(['', 'a', '3-1', '1-', '-1', '0-4294967295', '1,,2'])(
    'refuses %p',
    (text) => {
      expect(parseCpuset(text)).toBeNull();
    },
  );

  it('formats ascending numbers with ranges', () => {
    expect(formatCpuset([6, 0, 1, 2, 3, 3])).toBe('0-3,6');
    expect(formatCpuset([1, 3, 5])).toBe('1,3,5');
    expect(formatCpuset([])).toBe('');
  });
});
