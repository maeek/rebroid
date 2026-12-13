import type { StatusBadgeTone } from '@/components/ui/status-badge'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

type EffectiveFeatureStatus = {
  kind: 'unavailable' | 'sync-failed' | 'restart-required' | 'waiting' | 'off' | 'active' | 'applying'
  label:
    'Unavailable' | 'Sync failed' | 'Restart required' | 'Turning on…' | 'Turning off…' | 'Off' | 'Active' | 'Applying'
  tone: StatusBadgeTone
  description: string
}

// Features backed by a service the deployment can leave out of compose.yaml.
const optionalServiceFeatures = new Set<FeatureFlagState['key']>([
  'feature.ocr',
  'feature.firewall',
  'feature.egress-gateways',
  'feature.external-devices'
])

export const getEffectiveFeatureStatus = (feature: FeatureFlagState): EffectiveFeatureStatus => {
  if (!feature.supported) {
    return {
      kind: 'unavailable',
      label: 'Unavailable',
      tone: 'neutral',
      description: optionalServiceFeatures.has(feature.key)
        ? 'Its service is not installed in this deployment.'
        : 'Not supported by this deployment.'
    }
  }
  if (feature.syncStatus === 'failed') {
    return {
      kind: 'sync-failed',
      label: 'Sync failed',
      tone: 'danger',
      description:
        feature.owner === 'display'
          ? 'The display service did not acknowledge the saved setting.'
          : 'The owning service could not apply the saved setting.'
    }
  }
  if (feature.syncStatus === 'restart_required') {
    return {
      kind: 'restart-required',
      label: 'Restart required',
      tone: 'warning',
      description: 'A service restart is required to apply this state.'
    }
  }
  if (feature.owner === 'display' && feature.syncStatus === 'pending') {
    return {
      kind: 'waiting',
      label: feature.enabled ? 'Turning on…' : 'Turning off…',
      tone: 'warning',
      description: 'Saved. Waiting for the managed display service to apply it.'
    }
  }
  if (feature.syncStatus === 'applied' && feature.enabled === feature.effective) {
    if (feature.effective)
      return { kind: 'active', label: 'Active', tone: 'success', description: 'The configured state is active.' }
    return { kind: 'off', label: 'Off', tone: 'neutral', description: 'The feature is configured off.' }
  }
  return {
    kind: 'applying',
    label: 'Applying',
    tone: 'info',
    description: 'The owning service is still applying the saved setting.'
  }
}
