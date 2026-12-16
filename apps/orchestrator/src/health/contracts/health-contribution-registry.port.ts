import type { HealthContribution } from './health-contribution';

/** Injection token for registering health contributions. */
export const HEALTH_CONTRIBUTIONS = Symbol('HEALTH_CONTRIBUTIONS');

/** What a domain needs to publish an optional backend's health. */
export interface HealthContributionRegistryPort {
  /** Returns a function that removes the contribution again. */
  register(contribution: HealthContribution): () => void;
}
