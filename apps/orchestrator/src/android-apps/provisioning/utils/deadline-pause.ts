import { setTimeout as delay } from 'node:timers/promises';
import type { OperationDeadline } from '../../../common/operation-deadline';

/**
 * Waits one poll interval, never past the deadline. Rejects with the signal's
 * reason when it aborts.
 */
export const pauseWithinDeadline = (
  deadline: OperationDeadline,
  intervalMs: number,
  signal?: AbortSignal,
) => delay(Math.min(intervalMs, deadline.remainingMs()), undefined, { signal });
