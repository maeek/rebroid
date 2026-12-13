import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

/** The first feature this one needs that is turned off, or null when it can be turned on. */
export const missingFeatureDependency = (feature: FeatureFlagState, features: readonly FeatureFlagState[]) =>
  feature.dependencies.find(key => !features.find(candidate => candidate.key === key)?.enabled) ?? null
