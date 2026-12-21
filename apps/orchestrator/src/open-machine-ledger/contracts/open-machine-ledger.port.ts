import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import type { EntityManager } from 'typeorm';

/** Injection token for the open-machine ledger. */
export const OPEN_MACHINE_LEDGER = Symbol('OPEN_MACHINE_LEDGER');

/**
 * Counts one owner's open machines. It runs on the caller's transaction
 * manager, so the count and the admission that follow share one transaction.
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

/** What domains need from the ledger: register a counter, ask for a free slot. */
export interface OpenMachineLedgerPort {
  /** Registers a domain's counter under a key that is unique across domains. */
  register(key: string, counter: OpenMachineCounter): void;
  /**
   * Sums every counter in the given transaction and throws the caller's
   * conflict when the owner has reached the limit. Skipped without a limit or
   * while `feature.resource-quota` is off. With `feature`, refuses first
   * while that feature is not effective, inside the same transaction.
   */
  assertOpenMachineSlot(
    manager: EntityManager,
    ownerUserId: string | null,
    limit: number | undefined,
    errorShape: OpenMachineQuotaError,
    feature?: FeatureFlagKey,
  ): Promise<void>;
}
