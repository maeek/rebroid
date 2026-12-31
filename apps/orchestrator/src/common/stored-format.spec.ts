import { describe, it, expect } from 'vitest';
import { StoredFormatError, upgradeStoredFormat } from './stored-format';

describe('upgradeStoredFormat', () => {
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
