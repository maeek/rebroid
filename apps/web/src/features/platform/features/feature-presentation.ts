import type { ComponentType } from 'react'
import {
  IconBrandAndroid,
  IconBrandDocker,
  IconHammer,
  IconCast,
  IconDeviceDesktop,
  IconDeviceMobileShare,
  IconShield,
  IconGauge,
  IconSchema,
  IconTextRecognition,
  IconVideo,
  IconWorldShare
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { useTranslations } from 'next-intl'

export type FeaturesTranslator = ReturnType<typeof useTranslations<'platformFeatures'>>

// Message ids under `platformFeatures.names`, in display order.
const featureNamesInDisplayOrder = {
  'feature.docker': 'docker',
  'feature.android': 'android',
  'feature.workflows': 'workflows',
  'feature.ai': 'ai',
  'feature.ocr': 'ocr',
  'feature.display-virtual': 'displayVirtual',
  'feature.display-webrtc': 'displayWebrtc',
  'feature.external-devices': 'externalDevices',
  'feature.virtual-machines': 'virtualMachines',
  'feature.image-builder': 'imageBuilder',
  'feature.firewall': 'firewall',
  'feature.egress-gateways': 'egressGateways',
  'feature.resource-quota': 'resourceQuota'
} as const satisfies Record<FeatureFlagKey, string>

const featureGroups = [
  { id: 'usage', keys: ['feature.docker', 'feature.android', 'feature.virtual-machines'] },
  { id: 'automation', keys: ['feature.workflows', 'feature.ai', 'feature.ocr'] },
  {
    id: 'devices',
    keys: ['feature.display-virtual', 'feature.display-webrtc', 'feature.external-devices']
  },
  {
    id: 'platform',
    keys: ['feature.image-builder', 'feature.firewall', 'feature.egress-gateways', 'feature.resource-quota']
  }
] as const satisfies readonly { id: string; keys: readonly FeatureFlagKey[] }[]

const featureIcons = {
  'feature.docker': IconBrandDocker,
  'feature.android': IconBrandAndroid,
  'feature.workflows': IconSchema,
  'feature.ai': GradientSparklesIcon,
  'feature.ocr': IconTextRecognition,
  'feature.display-virtual': IconCast,
  'feature.display-webrtc': IconVideo,
  'feature.external-devices': IconDeviceMobileShare,
  'feature.virtual-machines': IconDeviceDesktop,
  'feature.image-builder': IconHammer,
  'feature.firewall': IconShield,
  'feature.egress-gateways': IconWorldShare,
  'feature.resource-quota': IconGauge
} satisfies Record<FeatureFlagKey, ComponentType<{ className?: string }>>

const displayRanks = new Map(Object.keys(featureNamesInDisplayOrder).map((key, index) => [key, index]))
const displayRank = (key: FeatureFlagKey) => displayRanks.get(key) ?? displayRanks.size

export const featureLabel = (key: FeatureFlagKey, t: FeaturesTranslator) =>
  t(`names.${featureNamesInDisplayOrder[key]}`)

export const featureIcon = (key: FeatureFlagKey) => featureIcons[key]

const orderFeaturesForDisplay = (features: readonly FeatureFlagState[]) =>
  features.toSorted((left, right) => displayRank(left.key) - displayRank(right.key))

/** Groups features for display; features outside the known groups are listed last under Other. */
export const groupFeaturesForDisplay = (features: readonly FeatureFlagState[], t: FeaturesTranslator) => {
  const ordered = orderFeaturesForDisplay(features)
  const grouped = featureGroups
    .map(group => ({
      id: group.id,
      title: t(`groups.${group.id}.title`),
      description: t(`groups.${group.id}.description`),
      features: ordered.filter(feature => (group.keys as readonly FeatureFlagKey[]).includes(feature.key))
    }))
    .filter(group => group.features.length > 0)
  const known = new Set<FeatureFlagKey>(featureGroups.flatMap(group => group.keys))
  const other = ordered.filter(feature => !known.has(feature.key))
  return other.length
    ? [
        ...grouped,
        { id: 'other', title: t('groups.other.title'), description: t('groups.other.description'), features: other }
      ]
    : grouped
}

export const featureDestination = (feature: FeatureFlagState, t: FeaturesTranslator) => {
  if (!feature.supported) return null

  if (feature.key === 'feature.docker' && feature.enabled)
    return { label: t('destinations.docker'), href: '/runtime/docker' }
  if (feature.key === 'feature.android' && feature.enabled)
    return { label: t('destinations.android'), href: '/platform/runtime' }
  if (feature.key === 'feature.ocr' && feature.enabled) return { label: t('destinations.ocr'), href: '/platform/ocr' }
  if (feature.key === 'feature.firewall' && feature.enabled)
    return { label: t('destinations.firewall'), href: '/security/firewall' }
  if (feature.key === 'feature.egress-gateways' && feature.enabled)
    return { label: t('destinations.egressGateways'), href: '/security/egress-gateways' }
  if (feature.key === 'feature.display-virtual' || feature.key === 'feature.display-webrtc')
    return { label: t('destinations.casting'), href: '/platform/casting' }
  if (feature.key === 'feature.ai' && feature.enabled) return { label: t('destinations.ai'), href: '/platform/ai' }
  if (feature.key === 'feature.workflows' && feature.enabled)
    return { label: t('destinations.workflows'), href: '/automations' }
  if (feature.key === 'feature.external-devices' && feature.enabled)
    return { label: t('destinations.externalDevices'), href: '/machines' }
  if (feature.key === 'feature.resource-quota') return { label: t('destinations.users'), href: '/security/users' }
  if (feature.key === 'feature.image-builder' && feature.enabled)
    return { label: t('destinations.imageBuilder'), href: '/runtime/images/build' }
  return null
}
