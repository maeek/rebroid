import { featureFlagKeys, features } from '@rebroid/core/capabilities/index'
import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'

// What the install runs. While the manifest cannot be read these stay shown, since hiding every device and Docker page
// would leave nothing to work with; the orchestrator still refuses what a turned-off feature forbids.
const usageFeatures = new Set(featureFlagKeys.filter(key => features[key].shownWhileUnknown))

/**
 * A feature admits new work only when the orchestrator reports it effective:
 * enabled, supported and synchronized with its owning service.
 */
export const isFeatureEffective = (manifest: FeatureFlagManifest | null | undefined, key: FeatureFlagKey) =>
  manifest ? manifest.features.some(feature => feature.key === key && feature.effective) : usageFeatures.has(key)
