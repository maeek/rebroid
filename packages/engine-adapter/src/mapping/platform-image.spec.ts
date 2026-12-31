import { describe, it, expect } from 'vitest';
import {
  platformImageFromInspect,
  platformImageFromSummary,
} from './platform-image';

const epoch = '1970-01-01T00:00:00.000Z';

describe('the date of an image', () => {
  it.each([
    [1_796_000_000, '2026-11-30T00:53:20.000Z'],
    [0, epoch],
    [undefined, epoch],
    [Number.NaN, epoch],
    [-62_135_596_800, '0001-01-01T00:00:00.000Z'],
  ])('of a list is read from %s', (Created, expected) => {
    expect(
      platformImageFromSummary({ Id: 'sha256:a', Created } as never).createdAt,
    ).toBe(expected);
  });

  it.each([
    ['2026-12-01T10:00:00.123456789Z', '2026-12-01T10:00:00.123Z'],
    ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000Z'],
    ['', epoch],
    [undefined, epoch],
    ['yesterday', epoch],
  ])('of one image is read from %s', (Created, expected) => {
    expect(
      platformImageFromInspect({ Id: 'sha256:a', Created } as never).createdAt,
    ).toBe(expected);
  });
});
