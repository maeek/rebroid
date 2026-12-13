import type { ComponentType } from 'react'
import {
  IconBrandDocker,
  IconCast,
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

const featureLabelsInDisplayOrder = {
  'feature.workflows': 'Workflows',
  'feature.ai': 'AI',
  'feature.ocr': 'OCR perception',
  'feature.display-virtual': 'Virtual displays',
  'feature.display-webrtc': 'WebRTC streaming',
  'feature.external-devices': 'External devices',
  'feature.image-builder': 'Image builder',
  'feature.firewall': 'Firewall enforcement',
  'feature.egress-gateways': 'Egress gateways',
  'feature.resource-quota': 'Resource quota'
} satisfies Record<FeatureFlagKey, string>

const featureGroups = [
  {
    id: 'automation',
    title: 'Automation',
    description: 'Workflows and the AI and perception features they use.',
    keys: ['feature.workflows', 'feature.ai', 'feature.ocr']
  },
  {
    id: 'devices',
    title: 'Devices and streaming',
    description: 'How devices are connected and shown in the viewer.',
    keys: ['feature.display-virtual', 'feature.display-webrtc', 'feature.external-devices']
  },
  {
    id: 'platform',
    title: 'Platform',
    description: 'Images, network policy and per-user limits.',
    keys: ['feature.image-builder', 'feature.firewall', 'feature.egress-gateways', 'feature.resource-quota']
  }
] as const satisfies readonly { id: string; title: string; description: string; keys: readonly FeatureFlagKey[] }[]

const featureIcons = {
  'feature.workflows': IconSchema,
  'feature.ai': GradientSparklesIcon,
  'feature.ocr': IconTextRecognition,
  'feature.display-virtual': IconCast,
  'feature.display-webrtc': IconVideo,
  'feature.external-devices': IconDeviceMobileShare,
  'feature.image-builder': IconBrandDocker,
  'feature.firewall': IconShield,
  'feature.egress-gateways': IconWorldShare,
  'feature.resource-quota': IconGauge
} satisfies Record<FeatureFlagKey, ComponentType<{ className?: string }>>

const displayRanks = new Map(Object.keys(featureLabelsInDisplayOrder).map((key, index) => [key, index]))
const displayRank = (key: FeatureFlagKey) => displayRanks.get(key) ?? displayRanks.size

export const featureLabel = (key: FeatureFlagKey) => featureLabelsInDisplayOrder[key]

export const featureIcon = (key: FeatureFlagKey) => featureIcons[key]

const orderFeaturesForDisplay = (features: readonly FeatureFlagState[]) =>
  features.toSorted((left, right) => displayRank(left.key) - displayRank(right.key))

/** Groups features for display; features outside the known groups are listed last under Other. */
export const groupFeaturesForDisplay = (features: readonly FeatureFlagState[]) => {
  const ordered = orderFeaturesForDisplay(features)
  const grouped = featureGroups
    .map(group => ({
      id: group.id,
      title: group.title,
      description: group.description,
      features: ordered.filter(feature => (group.keys as readonly FeatureFlagKey[]).includes(feature.key))
    }))
    .filter(group => group.features.length > 0)
  const known = new Set<FeatureFlagKey>(featureGroups.flatMap(group => group.keys))
  const other = ordered.filter(feature => !known.has(feature.key))
  return other.length
    ? [...grouped, { id: 'other', title: 'Other', description: 'Additional platform capabilities.', features: other }]
    : grouped
}

export const featureDestination = (feature: FeatureFlagState) => {
  if (!feature.supported) return null

  if (feature.key === 'feature.ocr' && feature.enabled) return { label: 'Connection settings', href: '/platform/ocr' }
  if (feature.key === 'feature.firewall' && feature.enabled)
    return { label: 'Open firewall', href: '/security/firewall' }
  if (feature.key === 'feature.egress-gateways' && feature.enabled)
    return { label: 'Manage egress gateways', href: '/security/egress-gateways' }
  if (feature.key === 'feature.display-virtual' || feature.key === 'feature.display-webrtc')
    return { label: 'View sessions', href: '/platform/casting' }
  if (feature.key === 'feature.ai' && feature.enabled) return { label: 'Manage AI providers', href: '/platform/ai' }
  if (feature.key === 'feature.workflows' && feature.enabled) return { label: 'Open workflows', href: '/automations' }
  if (feature.key === 'feature.external-devices' && feature.enabled)
    return { label: 'Open external devices', href: '/devices' }
  if (feature.key === 'feature.resource-quota') return { label: 'Manage users', href: '/security/users' }
  if (feature.key === 'feature.image-builder' && feature.enabled)
    return { label: 'Open image builder', href: '/runtime/images/build' }
  return null
}
