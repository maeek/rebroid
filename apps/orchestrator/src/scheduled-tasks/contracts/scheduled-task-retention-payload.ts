import { BadRequestException } from '@nestjs/common';
import type { ScheduledTaskActionContribution } from './scheduled-task-actions.port';

type Payload = Record<string, unknown> | null | undefined;

/**
 * Normalizer and run wrapper for an action configured by `retentionDays`
 * (1 to 3650, with a default). The run validates the stored payload again.
 */
export function withRetention(
  defaultDays: number,
  cleanup: (days: number) => Promise<unknown>,
): Pick<ScheduledTaskActionContribution, 'normalizePayload' | 'run'> {
  const daysFor = (payload: Payload) => {
    const value = payload?.retentionDays;
    if (value == null || value === '') return defaultDays;
    const days = typeof value === 'string' ? Number(value) : value;
    if (
      typeof days !== 'number' ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > 3650
    )
      throw new BadRequestException(
        'retentionDays must be an integer between 1 and 3650.',
      );
    return days;
  };
  return {
    normalizePayload: (payload) => ({ retentionDays: daysFor(payload) }),
    run: (payload) => cleanup(daysFor(payload)),
  };
}

export const cutoffDaysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000);
