import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { normalizeCronExpression } from './cron-schedule';

describe('cron schedule helpers', () => {
  it('rejects an invalid cron expression as a bad request', () => {
    expect(() => normalizeCronExpression('61 * * * *')).toThrow(
      BadRequestException,
    );
  });
});
