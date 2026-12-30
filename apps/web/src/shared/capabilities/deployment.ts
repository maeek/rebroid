import { features } from '@rebroid/core/capabilities/index'
import { featurePresentations } from '@/shared/capabilities'
import { composePartIds, type ComposePartId } from '@/shared/model/deployment/compose-parts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/**
 * What the features need from the Compose file. Of the features they depend on, only the needs of those that this
 * deployment does not support are in it, because the others already have theirs.
 */
export const neededComposeParts = (
  keys: readonly FeatureFlagKey[],
  supported: (key: FeatureFlagKey) => boolean
): ComposePartId[] => {
  const needed = new Set<ComposePartId>()
  const add = (key: FeatureFlagKey) => {
    for (const part of featurePresentations[key]?.deployment ?? []) needed.add(part)
    for (const dependency of features[key]?.dependencies ?? []) if (!supported(dependency)) add(dependency)
  }
  keys.forEach(add)
  return composePartIds.filter(id => needed.has(id))
}
