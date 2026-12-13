import type { FeatureFlagKey } from '../feature-flag.registry';

/**
 * Lets a module refuse to turn a feature off while something still depends on it, for example devices that
 * use an egress gateway. Register it with `FeatureFlagsService.registerDisableBlocker`.
 */
export interface FeatureDisableBlocker {
  /** The features whose disabling this blocker guards. */
  readonly features: readonly FeatureFlagKey[];
  /** Rejects with the HTTP error to return when the features cannot be turned off now. */
  assertCanDisable(): Promise<void>;
}
