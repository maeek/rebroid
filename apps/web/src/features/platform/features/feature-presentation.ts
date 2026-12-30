import { featurePresentations } from '@/shared/capabilities'
import type { FeaturePresentation } from '@/shared/capabilities/definition'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { useTranslations } from 'next-intl'

export type FeaturesTranslator = ReturnType<typeof useTranslations<'platformFeatures'>>

const featureGroups = [
  'usage',
  'automation',
  'devices',
  'platform'
] as const satisfies readonly FeaturePresentation['group'][]

/** Undefined for a feature that only the orchestrator knows. */
const presentationOf = (key: FeatureFlagKey): FeaturePresentation | undefined => featurePresentations[key]
const displayRank = (key: FeatureFlagKey) => presentationOf(key)?.order ?? Number.MAX_SAFE_INTEGER

export const featureLabel = (key: FeatureFlagKey, t: FeaturesTranslator) => t(`names.${featurePresentations[key].name}`)

export const featureDocs = (key: FeatureFlagKey) => featurePresentations[key].docs

export const featureIcon = (key: FeatureFlagKey) => featurePresentations[key].Icon

const orderFeaturesForDisplay = (features: readonly FeatureFlagState[]) =>
  features.toSorted((left, right) => displayRank(left.key) - displayRank(right.key))

/** Groups features for display; features outside the known groups are listed last under Other. */
export const groupFeaturesForDisplay = (features: readonly FeatureFlagState[], t: FeaturesTranslator) => {
  const ordered = orderFeaturesForDisplay(features)
  const grouped = featureGroups
    .map(id => ({
      id,
      title: t(`groups.${id}.title`),
      description: t(`groups.${id}.description`),
      features: ordered.filter(feature => presentationOf(feature.key)?.group === id)
    }))
    .filter(group => group.features.length > 0)
  const known = new Set(grouped.flatMap(group => group.features))
  const other = ordered.filter(feature => !known.has(feature))
  return other.length
    ? [
        ...grouped,
        { id: 'other', title: t('groups.other.title'), description: t('groups.other.description'), features: other }
      ]
    : grouped
}

export const featureDestination = (feature: FeatureFlagState, t: FeaturesTranslator) => {
  const destination = presentationOf(feature.key)?.destination
  if (!feature.supported || !destination || !(feature.enabled || destination.whileOff)) return null
  return { label: t(`destinations.${destination.label}`), href: destination.href }
}
