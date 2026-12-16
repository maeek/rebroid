import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';

/**
 * Counts one owner's open machines. It runs on the caller's transaction
 * manager, so the count and the admission that follows share one transaction.
 */
export type OpenMachineCounter = (
  manager: EntityManager,
  ownerUserId: string | null,
) => Promise<number>;

/**
 * Builds the conflict a domain raises when its owner has no free slot, from
 * the open count and the limit. Each domain keeps its own code and message,
 * for example `open_app_quota_exceeded` or `open_machine_quota_exceeded`.
 */
export type OpenMachineQuotaError = (open: number, limit: number) => Error;

/**
 * The owner's open-machine limit, shared by every domain that admits machines.
 * Domains register a counter at startup; callers ask for a free slot inside
 * the transaction that admits the machine. The ledger imports no domain.
 */
@Injectable()
export class OpenMachineLedger {
  private readonly counters = new Map<string, OpenMachineCounter>();

  constructor(
    @Inject(FeatureFlagsService)
    private readonly features: Pick<FeatureFlagsService, 'isEnabled'>,
  ) {}

  /** Registers a domain's counter under a key that is unique across domains. */
  register(key: string, counter: OpenMachineCounter) {
    if (this.counters.has(key))
      throw new Error(`Open-machine counter "${key}" is already registered.`);
    this.counters.set(key, counter);
  }

  /**
   * Sums every counter in the given transaction and throws the caller's
   * conflict when the owner has reached the limit. Skipped without a limit or
   * while `feature.resource-quota` is off.
   */
  async assertOpenMachineSlot(
    manager: EntityManager,
    ownerUserId: string | null,
    limit: number | undefined,
    errorShape: OpenMachineQuotaError,
  ) {
    if (
      limit === undefined ||
      !this.features.isEnabled('feature.resource-quota')
    )
      return;
    let open = 0;
    // One transaction connection: counters run in turn, never in parallel.
    for (const counter of this.counters.values())
      open += await counter(manager, ownerUserId);
    if (open >= limit) {
      throw errorShape(open, limit);
    }
  }
}
