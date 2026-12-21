import type { FeaturesTranslator } from './feature-presentation'
import type { BadgeTone } from '@/components/ui/badge'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

type EffectiveFeatureStatus = {
  kind: 'unavailable' | 'unreachable' | 'sync-failed' | 'restart-required' | 'waiting' | 'off' | 'active' | 'applying'
  label: string
  tone: BadgeTone
  description: string
  /** Whether the step that failed can be run again from the page. */
  retryable?: boolean
}

export const getEffectiveFeatureStatus = (feature: FeatureFlagState, t: FeaturesTranslator): EffectiveFeatureStatus => {
  // The orchestrator checks what each feature needs and says what is missing, for example an unmounted socket.
  if (!feature.supported) {
    return {
      kind: 'unavailable',
      label: t('status.unavailable.label'),
      tone: 'neutral',
      description: feature.support.message || t('status.unavailable.unsupported')
    }
  }
  if (feature.syncStatus === 'failed') {
    return {
      kind: 'sync-failed',
      label: t('status.syncFailed.label'),
      tone: 'danger',
      description: feature.owner === 'display' ? t('status.syncFailed.display') : t('status.syncFailed.owner'),
      retryable: feature.owner !== 'display'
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
  if (feature.syncStatus === 'pending' && !feature.enabled) {
    return {
      kind: 'waiting',
      label: t('status.waiting.turningOff'),
      tone: 'warning',
      description: t('status.waiting.stopping')
    }
  }
  if (feature.enabled && feature.support.status === 'unreachable') {
    return {
      kind: 'unreachable',
      label: t('status.unreachable.label'),
      tone: 'warning',
      description: feature.support.message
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
