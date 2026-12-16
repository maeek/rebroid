import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type {
  OpenMachineCounter,
  OpenMachineLedgerPort,
  OpenMachineQuotaError,
} from './contracts/open-machine-ledger.port';

/**
 * The owner's open-machine limit, shared by every domain that admits machines.
 * Domains register a counter at startup; callers ask for a free slot inside
 * the transaction that admits the machine. The ledger imports no domain.
 */
@Injectable()
export class OpenMachineLedger implements OpenMachineLedgerPort {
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
