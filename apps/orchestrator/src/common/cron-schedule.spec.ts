import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { normalizeCronExpression } from './cron-schedule';

describe('cron schedule helpers', () => {
  it('trims a valid cron expression', () => {
    expect(normalizeCronExpression('  */15 * * * *  ')).toBe('*/15 * * * *');
  });

  it('rejects an invalid cron expression as a bad request', () => {
    expect(() => normalizeCronExpression('61 * * * *')).toThrow(
      BadRequestException,
    );
  });
});
