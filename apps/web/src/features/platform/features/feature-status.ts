import type { FeaturesTranslator } from './feature-presentation'
import type { BadgeTone } from '@/components/ui/badge'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

type EffectiveFeatureStatus = {
  kind: 'unavailable' | 'sync-failed' | 'restart-required' | 'waiting' | 'off' | 'active' | 'applying'
  label: string
  tone: BadgeTone
  description: string
}

// Features backed by a service the deployment can leave out of compose.yaml.
const optionalServiceFeatures = new Set<FeatureFlagState['key']>([
  'feature.ocr',
  'feature.firewall',
  'feature.egress-gateways',
  'feature.external-devices'
])

const unavailableDescription = (feature: FeatureFlagState, t: FeaturesTranslator) => {
  // Virtual machines become supported once a host is configured.
  if (feature.key === 'feature.virtual-machines') return t('status.unavailable.noHost')
  return optionalServiceFeatures.has(feature.key)
    ? t('status.unavailable.serviceMissing')
    : t('status.unavailable.unsupported')
}

export const getEffectiveFeatureStatus = (feature: FeatureFlagState, t: FeaturesTranslator): EffectiveFeatureStatus => {
  if (!feature.supported) {
    return {
      kind: 'unavailable',
      label: t('status.unavailable.label'),
      tone: 'neutral',
      description: unavailableDescription(feature, t)
    }
  }
  if (feature.syncStatus === 'failed') {
    return {
      kind: 'sync-failed',
      label: t('status.syncFailed.label'),
      tone: 'danger',
      description: feature.owner === 'display' ? t('status.syncFailed.display') : t('status.syncFailed.owner')
    }
  }
  if (feature.syncStatus === 'restart_required') {
    return {
      kind: 'restart-required',
      label: t('status.restartRequired.label'),
      tone: 'warning',
      description: t('status.restartRequired.description')
    }
  }
  if (feature.owner === 'display' && feature.syncStatus === 'pending') {
    return {
      kind: 'waiting',
      label: feature.enabled ? t('status.waiting.turningOn') : t('status.waiting.turningOff'),
      tone: 'warning',
      description: t('status.waiting.description')
    }
  }
  if (feature.syncStatus === 'applied' && feature.enabled === feature.effective) {
    if (feature.effective)
      return {
        kind: 'active',
        label: t('status.active.label'),
        tone: 'success',
        description: t('status.active.description')
      }
    return { kind: 'off', label: t('status.off.label'), tone: 'neutral', description: t('status.off.description') }
  }
  return {
    kind: 'applying',
    label: t('status.applying.label'),
    tone: 'info',
    description: t('status.applying.description')
  }
}
