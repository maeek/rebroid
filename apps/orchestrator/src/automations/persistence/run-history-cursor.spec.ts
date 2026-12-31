import { describe, it, expect } from 'vitest';
import {
  decodeRunHistoryCursor,
  encodeRunHistoryCursor,
} from './run-history-cursor';

describe('run history cursor', () => {
  it('round-trips the snapshot and offset', () => {
    const cursor = encodeRunHistoryCursor({ before: 1204, offset: 50 });

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeRunHistoryCursor(cursor)).toEqual({
      before: 1204,
      offset: 50,
    });
  });

  it.each([
    ['not base64url', 'a+b/c='],
    ['not JSON', Buffer.from('nope').toString('base64url')],
    ['a negative offset', encodeRunHistoryCursor({ before: 1, offset: -1 })],
    [
      'a fractional snapshot',
      Buffer.from(JSON.stringify({ b: 1.5, o: 0 })).toString('base64url'),
    ],
    [
      'missing fields',
      Buffer.from(JSON.stringify({ b: 1 })).toString('base64url'),
    ],
    ['an oversized offset', encodeRunHistoryCursor({ before: 1, offset: 2e6 })],
    ['too long', 'a'.repeat(129)],
  ])('rejects %s', (_label, value) => {
    expect(decodeRunHistoryCursor(value)).toBeUndefined();
  });
});
