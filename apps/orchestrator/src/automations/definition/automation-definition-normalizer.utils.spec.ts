import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  normalizePositiveInteger,
  normalizeStepId,
} from './automation-definition-normalizer.utils';

describe('automation definition normalizer utils', () => {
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
