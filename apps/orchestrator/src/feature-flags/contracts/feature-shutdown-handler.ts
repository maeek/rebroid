import type { ShutdownItemKind } from '@rebroid/core/capabilities/index';
import type { FeatureFlagKey } from '../feature-flag.registry';

/** What turning a feature off would stop or detach, for the confirmation dialog. */
export interface FeatureShutdownImpactItem {
  kind: ShutdownItemKind;
  count: number;
}

/**
 * Lets the module that owns a `stop_active` feature stop its active work after the feature is turned off.
 * Register it with `FeatureFlagsService.registerShutdownHandler`.
 *
 * The flag is committed before teardown starts, so new work is already refused. Teardown must be idempotent:
 * it runs again after an orchestrator restart and from a retry until it completes for the revision.
 */
export interface FeatureShutdownHandler {
  readonly feature: FeatureFlagKey;
  /** What teardown would stop or detach right now. */
  impact(): Promise<FeatureShutdownImpactItem[]>;
  /** Stops the feature's active work. The signal aborts when a newer revision turns the feature back on. */
  teardown(revision: number, signal: AbortSignal): Promise<void>;
}
