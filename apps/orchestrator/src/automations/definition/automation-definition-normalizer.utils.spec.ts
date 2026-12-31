import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  normalizePositiveInteger,
  normalizeStepId,
} from './automation-definition-normalizer.utils';

describe('automation definition normalizer utils', () => {
  it('builds stable step ids and preserves explicit ids', () => {
    expect(normalizeStepId(' custom ', 'android.tap', 0)).toBe('custom');
    expect(normalizeStepId(undefined, 'android.tap', 0)).toBe('android-tap-1');
  });

  it('rejects invalid step ids and positive integers with descriptive errors', () => {
    expect(() => normalizeStepId('x'.repeat(121), 'step', 0)).toThrow(
      BadRequestException,
    );
    expect(() => normalizePositiveInteger(0, 'count')).toThrow(
      BadRequestException,
    );
    expect(normalizePositiveInteger(3, 'count')).toBe(3);
  });
});
