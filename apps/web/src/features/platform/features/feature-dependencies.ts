import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

/** The first feature this one needs that is turned off, or null when it can be turned on. */
export const missingFeatureDependency = (feature: FeatureFlagState, features: readonly FeatureFlagState[]) =>
  feature.dependencies.find(key => !features.find(candidate => candidate.key === key)?.enabled) ?? null

/** The feature and every enabled feature that needs it: what the orchestrator turns off together. */
const featuresTurnedOffWith = (key: FeatureFlagKey, features: readonly FeatureFlagState[]) => {
  const off = new Set<FeatureFlagKey>([key])
  let grew = true
  while (grew) {
    grew = false
    for (const feature of features) {
      if (feature.enabled && !off.has(feature.key) && feature.dependencies.some(dependency => off.has(dependency))) {
        off.add(feature.key)
        grew = true
      }
    }
  }
  return features.filter(feature => off.has(feature.key))
}

/** Whether turning the feature off stops running work, so the page asks first and says what stops. */
export const disablingStopsWork = (key: FeatureFlagKey, features: readonly FeatureFlagState[]) =>
  featuresTurnedOffWith(key, features).some(feature => feature.disablePolicy === 'stop_active')
