import { describe, it, expect } from 'vitest';
import { parseByteRange } from './http-range';

describe('parseByteRange', () => {
  it('serves the whole file without a usable single range', () => {
    for (const header of [
      undefined,
      '',
      'items=0-1',
      'bytes=0-1,4-5',
      'bytes=x-y',
      'bytes=5-2',
    ])
      expect(parseByteRange(header, 10)).toEqual({ kind: 'full' });
  });

  it('reads a closed, open and suffix range', () => {
    expect(parseByteRange('bytes=2-5', 10)).toEqual({
      kind: 'partial',
      start: 2,
      end: 5,
    });
    expect(parseByteRange('bytes=4-', 10)).toEqual({
      kind: 'partial',
      start: 4,
      end: 9,
    });
    expect(parseByteRange('bytes=8-100', 10)).toEqual({
      kind: 'partial',
      start: 8,
      end: 9,
    });
    expect(parseByteRange('bytes=-3', 10)).toEqual({
      kind: 'partial',
      start: 7,
      end: 9,
    });
    expect(parseByteRange('bytes=-30', 10)).toEqual({
      kind: 'partial',
      start: 0,
      end: 9,
    });
  });

  it('refuses a range that starts past the end', () => {
    expect(parseByteRange('bytes=10-', 10)).toEqual({ kind: 'unsatisfiable' });
    expect(parseByteRange('bytes=-0', 10)).toEqual({ kind: 'unsatisfiable' });
    expect(parseByteRange('bytes=0-', 0)).toEqual({ kind: 'unsatisfiable' });
  });
});
