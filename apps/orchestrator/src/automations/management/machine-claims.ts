import { Injectable } from '@nestjs/common';
import type { StoredTarget } from '@rebroid/core/automation/stored-target';

type MachineColumns = Pick<StoredTarget, 'targetHostId' | 'targetDeviceId'>;

interface Claim {
  /** The first run of those that led to this one. Undefined for a run that only starts. */
  rootRunId: string | undefined;
  /** Deletes or replaces the machine. Otherwise a run is about to reserve it. */
  replaces: boolean;
}

/** Another run deletes or replaces the machine, or starts on it, at this moment. */
export class MachineClaimedError extends Error {}

/**
 * Who deletes, recreates or updates a machine right now, or stores a run that
 * reserves it. A run reserves its machine in the database, but a management
 * step names a machine without a reservation. Without this, a run could start,
 * or a second such step begin, between the look for other runs and the change.
 * It is enough to keep it in memory, because there is one orchestrator.
 */
@Injectable()
export class MachineClaims {
  private readonly claims = new Map<string, Set<Claim>>();

  /** Does the work, or throws before it begins when it could meet that of other runs. */
  async during<T>(
    machines: readonly MachineColumns[],
    claim: Claim,
    work: () => Promise<T>,
  ): Promise<T> {
    const keys = machines.map(({ targetHostId, targetDeviceId }) =>
      JSON.stringify([targetHostId, targetDeviceId]),
    );
    const isInTheWay = ({ rootRunId, replaces }: Claim) =>
      (replaces || claim.replaces) &&
      (rootRunId === undefined || rootRunId !== claim.rootRunId);
    if (keys.some((key) => [...(this.claims.get(key) ?? [])].some(isInTheWay)))
      throw new MachineClaimedError();
    const own = { ...claim };
    for (const key of keys)
      this.claims.set(key, (this.claims.get(key) ?? new Set()).add(own));
    try {
      return await work();
    } finally {
      for (const key of keys) {
        this.claims.get(key)?.delete(own);
        if (this.claims.get(key)?.size === 0) this.claims.delete(key);
      }
    }
  }
}
