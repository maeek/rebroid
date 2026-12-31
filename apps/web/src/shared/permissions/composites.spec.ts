import { describe, expect, it } from 'vitest'
import { ownedViewerCapabilities, viewerCapabilitiesFor, viewerCapabilitiesLost } from './viewer-capabilities'
import { canRunAiAgent, canSaveAgentWorkflow } from './workflows'
import type { PermissionId, PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

const grant = (...ids: PermissionId[]): PermissionMap => Object.fromEntries(ids.map(id => [id, true]))
const features =
  (...keys: FeatureFlagKey[]) =>
  (key: FeatureFlagKey) =>
    keys.includes(key)
const bools = [false, true] as const

describe('workflow composites', () => {
  it.each(bools.flatMap(ai => bools.flatMap(run => bools.map(runAi => [ai, run, runAi] as const))))(
    'runs the AI agent with the feature, run, run-ai and screenshots (ai=%s, run=%s, runAi=%s)',
    (ai, run, runAi) => {
      const permissions = { 'automations:run': run, 'automations:run-ai': runAi }
      const isOn = ai ? features('feature.ai') : features()
      expect(canRunAiAgent({ ...permissions, 'applications:capture-screenshot': true }, isOn)).toBe(ai && run && runAi)
      expect(canRunAiAgent(permissions, isOn)).toBe(false)
    }
  )

  it.each(bools.flatMap(enabled => bools.map(manage => [enabled, manage] as const)))(
    'saves an agent workflow with the feature and manage (workflows=%s, manage=%s)',
    (enabled, manage) => {
      const isEnabled = enabled ? features('feature.workflows') : features()
      expect(canSaveAgentWorkflow({ 'automations:manage': manage }, isEnabled)).toBe(enabled && manage)
    }
  )
})

describe('viewer capabilities', () => {
  const all = grant('applications:control-viewer', 'applications:sync-clipboard', 'applications:capture-screenshot')

  it('maps viewer permissions and withholds them from foreign devices', () => {
    expect(viewerCapabilitiesFor(all)).toEqual({ control: true, clipboard: true, screenshot: true })
    expect(viewerCapabilitiesFor(grant('applications:sync-clipboard'))).toEqual({
      control: false,
      clipboard: true,
      screenshot: false
    })
    expect(ownedViewerCapabilities(all, false)).toEqual({ control: true, clipboard: true, screenshot: true })
    expect(ownedViewerCapabilities(all, true)).toEqual({ control: false, clipboard: false, screenshot: false })
  })

  it.each(['control', 'clipboard', 'screenshot'] as const)('reports %s as lost only when it was granted', key => {
    const none = { control: false, clipboard: false, screenshot: false }
    const granted = { ...none, [key]: true }
    expect(viewerCapabilitiesLost(granted, none)).toBe(true)
    expect(viewerCapabilitiesLost(granted, granted)).toBe(false)
    expect(viewerCapabilitiesLost(none, granted)).toBe(false)
    expect(viewerCapabilitiesLost(none, none)).toBe(false)
  })
})
