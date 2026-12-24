import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import type { OperationDeadline } from '../../common/operation-deadline';
import type { ServiceHealthDto } from '../dto/health-response.dto';

/** Entries a contribution reports under its key, such as one per host, by entry id. */
export type HealthContributionEntries = Readonly<
  Record<string, ServiceHealthDto>
>;

interface HealthContributionProbeContext {
  /** Summary reads are cached and bounded tighter than full diagnostics. */
  summary: boolean;
  deadline: OperationDeadline;
}

/**
 * An optional backend's health check. Results appear under `key` in the
 * diagnostics `services` map while any of `features` is enabled, or always when
 * it names none. They never change the top-level `ok` or the booleans that gate device pages.
 */
export interface HealthContribution {
  /** Unique key under `services`. It must not collide with a built-in service. */
  key: string;
  /** The features that use the backend. Left out when the whole installation does. */
  features?: readonly FeatureFlagKey[];
  /** Message shown when the probe throws or exceeds its deadline. */
  unavailableMessage: string;
  /** How long a summary sample stays fresh. Defaults to 5 seconds. */
  freshnessMs?: number;
  /** Probe deadline per reading. Defaults to 3 seconds for summaries and 10 seconds for full reads. */
  deadlineMs?: { summary?: number; full?: number };
  probe(
    context: HealthContributionProbeContext,
  ): Promise<HealthContributionEntries>;
}
