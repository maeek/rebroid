import type { ContainerUpdate } from '@rebroid/core/contracts/docker';
import { setTimeout as delay } from 'node:timers/promises';
import { isRequestRejection } from '../../common/errors/request-rejected.error';
import { hasEnded } from '../containers/services/docker-container-update.service';

interface Pace {
  pollMs: number;
  /** How long a host may say nothing before its update counts as lost. */
  silenceMs: number;
  /** How long an update may take, with the pull of a large image. */
  lastingMs: number;
}

const unhurried: Pace = {
  pollMs: 2_000,
  silenceMs: 10 * 60_000,
  lastingMs: 2 * 60 * 60_000,
};

/**
 * Reads an update until it ends. Null means that nobody knows how it ended:
 * the host stayed silent, or the process that did it started anew.
 */
export const followUpdate = async (
  read: () => Promise<ContainerUpdate>,
  signal: AbortSignal,
  { pollMs, silenceMs, lastingMs }: Pace = unhurried,
): Promise<ContainerUpdate | null> => {
  const startedAt = performance.now();
  let heardAt = startedAt;
  for (;;) {
    try {
      const update = await read();
      if (hasEnded(update)) return update;
      heardAt = performance.now();
    } catch (error) {
      if (isRequestRejection(error, 'not_found')) return null;
    }
    const now = performance.now();
    if (now - heardAt >= silenceMs || now - startedAt >= lastingMs) return null;
    await delay(pollMs, undefined, { signal });
  }
};
