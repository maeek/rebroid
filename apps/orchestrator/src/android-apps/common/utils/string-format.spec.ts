import { describe, it, expect } from 'vitest';
import { formatUnderscoreLabel } from './string-format';

describe('formatUnderscoreLabel', () => {
  it('formats underscore-delimited labels for display', () => {
    expect(formatUnderscoreLabel('android_booting')).toBe('Android Booting');
    expect(formatUnderscoreLabel('__network_creating__')).toBe(
      'Network Creating',
    );
  });
});
