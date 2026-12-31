import { describe, expect, it } from 'vitest';
import { pictureAt, PictureCheck, RepeatCheck, startOf } from './content';

const numberOf = (source: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(source);
  return bytes;
};

describe('PictureCheck', () => {
  /** Longer than the pattern, so that it starts again. */
  const stream = Buffer.concat([
    numberOf(300),
    pictureAt(startOf(300), 1024 * 1024),
    pictureAt(startOf(300), 5_000),
  ]);
  const checkOf = (bytes: Buffer, chunkBytes: number) => {
    const check = new PictureCheck();
    for (let at = 0; at < bytes.length; at += chunkBytes)
      check.push(bytes.subarray(at, at + chunkBytes));
    return check;
  };

  it('accepts a stream however it is split', () => {
    for (const chunkBytes of [3, 65_536, stream.length]) {
      const check = checkOf(stream, chunkBytes);
      expect(check.source).toBe(300);
      expect(check.isIntact).toBe(true);
    }
  });

  it('notices a changed, a missing and a repeated byte, and another stream', () => {
    const changed = Buffer.from(stream);
    changed[700_000] ^= 1;
    const part = (from: number, to?: number) => stream.subarray(from, to);
    const wrong = [
      changed,
      Buffer.concat([part(0, 70_000), part(70_001)]),
      Buffer.concat([part(0, 70_000), part(69_999)]),
      Buffer.concat([part(0, 70_000), pictureAt(startOf(301), 5_000)]),
    ];
    for (const bytes of wrong)
      expect(checkOf(bytes, 16_384).isIntact).toBe(false);
  });
});

describe('RepeatCheck', () => {
  it('compares across the end of what repeats', () => {
    const check = new RepeatCheck(Buffer.from('abc'));
    check.push(Buffer.from('ab'));
    check.push(Buffer.from('cabca'));
    expect(check.isIntact).toBe(true);
    check.push(Buffer.from('c'));
    expect(check.isIntact).toBe(false);
  });
});
