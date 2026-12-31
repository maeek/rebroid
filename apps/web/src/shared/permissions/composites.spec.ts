import { describe, expect, it } from 'vitest'
import { viewerCapabilitiesLost } from './viewer-capabilities'
import { canSaveAgentWorkflow } from './workflows'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

const features =
  (...keys: FeatureFlagKey[]) =>
  (key: FeatureFlagKey) =>
    keys.includes(key)
const bools = [false, true] as const

describe('workflow composites', () => {
  it.each(bools.flatMap(enabled => bools.map(manage => [enabled, manage] as const)))(
    'saves an agent workflow with the feature and manage (workflows=%s, manage=%s)',
    (enabled, manage) => {
      const isEnabled = enabled ? features('feature.workflows') : features()
      expect(canSaveAgentWorkflow({ 'automations:manage': manage }, isEnabled)).toBe(enabled && manage)
    }
  )
})

describe('viewer capabilities', () => {
  it.each(['control', 'clipboard', 'screenshot'] as const)('reports %s as lost only when it was granted', key => {
    const none = { control: false, clipboard: false, screenshot: false }
    const granted = { ...none, [key]: true }
    expect(viewerCapabilitiesLost(granted, none)).toBe(true)
    expect(viewerCapabilitiesLost(granted, granted)).toBe(false)
    expect(viewerCapabilitiesLost(none, granted)).toBe(false)
    expect(viewerCapabilitiesLost(none, none)).toBe(false)
  })
})
