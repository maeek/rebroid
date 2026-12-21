import type { FeatureFlagKey } from '../feature-flag.registry';

/**
 * Whether the deployment provides what a feature needs.
 *
 * - `available`: it is provided and answers.
 * - `not_configured`: a required config value is empty.
 * - `missing`: a configured socket or path does not exist.
 * - `unreachable`: it exists but did not answer within the probe deadline.
 */
export const featureSupportStatuses = [
  'available',
  'not_configured',
  'missing',
  'unreachable',
] as const;

export type FeatureSupportStatus = (typeof featureSupportStatuses)[number];

/** A support status with a short message for people. Messages carry no secrets and no raw upstream errors. */
export interface FeatureSupport {
  status: FeatureSupportStatus;
  message: string;
}

/** `unreachable` stays supported, so an engine restart does not hide pages or start a teardown. */
export const isSupportedStatus = (status: FeatureSupportStatus) =>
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
