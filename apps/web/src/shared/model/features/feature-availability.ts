import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'

/**
 * A feature admits new work only when the orchestrator reports it effective:
 * enabled, supported and synchronized with its owning service.
 */
export const isFeatureEffective = (manifest: FeatureFlagManifest | null | undefined, key: FeatureFlagKey) =>
  manifest?.features.some(feature => feature.key === key && feature.effective) === true
