import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

/** The first feature this one needs that is turned off, or null when it can be turned on. */
export const missingFeatureDependency = (feature: FeatureFlagState, features: readonly FeatureFlagState[]) =>
  feature.dependencies.find(key => !features.find(candidate => candidate.key === key)?.enabled) ?? null

/**
 * The changes that set a feature, in one atomic update. Turning a feature off also turns off the enabled features
 * that need it, because the orchestrator refuses to leave them on without it.
 */
export const featureChanges = (
  features: readonly FeatureFlagState[],
  key: FeatureFlagKey,
  enabled: boolean
): { key: FeatureFlagKey; enabled: boolean }[] => {
  const changes = [{ key, enabled }]
  if (enabled) return changes
  const off = new Set<FeatureFlagKey>([key])
  for (let added = true; added;) {
    added = false
    for (const feature of features) {
      if (off.has(feature.key) || !feature.enabled || !feature.dependencies.some(dependency => off.has(dependency)))
        continue
      off.add(feature.key)
      changes.push({ key: feature.key, enabled: false })
      added = true
    }
  }
  return changes
}
