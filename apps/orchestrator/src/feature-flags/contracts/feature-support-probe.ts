import type { FeatureSupport } from '@rebroid/core/contracts/feature-flags';
import type { FeatureFlagKey } from '../feature-flag.registry';

export type { FeatureSupport };

/** `unreachable` stays supported, so an engine restart does not hide pages or start a teardown. */
export const isSupportedStatus = (status: FeatureSupport['status']) =>
  status === 'available' || status === 'unreachable';

/**
 * Lets the module that owns a feature's backend report whether the deployment provides it, for example that the
 * Docker socket exists and the engine answers. Register it with `FeatureFlagsService.registerSupportProbe`.
 */
export interface FeatureSupportProbe {
  /** The features this probe reports for. */
  readonly features: readonly FeatureFlagKey[];
  /**
   * Checks the backend. The signal aborts when the probe deadline passes; a probe that does not settle by then
   * reports `unreachable`.
   */
  probe(signal: AbortSignal): Promise<FeatureSupport>;
}
