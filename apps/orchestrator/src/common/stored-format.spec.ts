import { describe, it, expect } from 'vitest';
import { StoredFormatError, upgradeStoredFormat } from './stored-format';

describe('upgradeStoredFormat', () => {
  it('applies each upgrade from the stored format to the current one', () => {
    const upgraded = upgradeStoredFormat(
      { a: 1 },
      1,
      3,
      {
        1: (document) => ({ ...document, b: 2 }),
        2: ({ a, ...rest }) => ({ ...rest, renamed: a }),
      },
      'A document',
    );

    expect(upgraded).toEqual({ b: 2, renamed: 1 });
  });

  it('refuses formats from a newer release, unknown formats and missing upgrades', () => {
    expect(() => upgradeStoredFormat({}, 3, 2, {}, 'A document')).toThrow(
      /format 3, written by a newer Rebroid release; this release reads up to format 2/,
    );
    expect(() =>
      upgradeStoredFormat({}, Number.NaN, 2, {}, 'A document'),
    ).toThrow(StoredFormatError);
    expect(() => upgradeStoredFormat({}, 1, 2, {}, 'A document')).toThrow(
      'A document uses format 1, which this release can no longer upgrade.',
    );
  });
});
