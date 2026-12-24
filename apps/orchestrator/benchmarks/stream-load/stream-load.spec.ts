import { pictureAt, PictureCheck, RepeatCheck, startOf } from './content';
import { type Checked, problemsOf } from './report';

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

describe('problemsOf', () => {
  const reader = {
    number: 0,
    pace: 'fast',
    bytes: 1,
    longestGapMs: 20,
    source: 0,
    isIntact: true,
  } as const;
  const run: Checked = {
    readers: [reader, { ...reader, number: 1, pace: 'stopped', source: 1 }],
    inputs: [
      { bytes: 1, isIntact: true },
      { bytes: 1, isIntact: true },
    ],
    ended: [],
    heldGrowthBytes: 10,
    maxGrowthBytes: 10,
  };

  it('finds nothing wrong with a run whose stopped reader is given up on', () => {
    const stopped = { ...run.readers[1], bytes: 0, longestGapMs: 60_000 };
    expect(
      problemsOf({
        ...run,
        readers: [reader, stopped],
        ended: [{ reader: 1, reason: 'slow_client' }],
      }),
    ).toEqual([]);
  });

  it.each<[string, Partial<Checked>]>([
    ['Reader 0 got wrong data.', { readers: [{ ...reader, isIntact: false }] }],
    ['Reader 0 got no data for 0.0 s.', { readers: [{ ...reader, bytes: 0 }] }],
    [
      'Reader 0 got no data for 6.0 s.',
      { readers: [{ ...reader, longestGapMs: 6_000 }] },
    ],
    [
      'Reader 1 got the stream of another reader.',
      { readers: [reader, { ...reader, number: 1 }] },
    ],
    ['Source 0 got wrong input.', { inputs: [{ bytes: 1, isIntact: false }] }],
    ['Source 0 got no input.', { inputs: [{ bytes: 0, isIntact: true }] }],
    [
      'The stream of reader 0 ended early: slow_client.',
      { ended: [{ reader: 0, reason: 'slow_client' }] },
    ],
    [
      'The stream of reader 1 ended early: upstream_failed.',
      { ended: [{ reader: 1, reason: 'upstream_failed' }] },
    ],
    [
      'The memory in use grew by 2.0 MiB, more than the limit of 0.0 MiB.',
      { heldGrowthBytes: 2 * 1024 * 1024 },
    ],
  ])('says: %s', (problem, wrong) => {
    expect(problemsOf({ ...run, ...wrong })).toEqual([problem]);
  });
});
