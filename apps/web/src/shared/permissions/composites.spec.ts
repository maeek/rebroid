import { describe, expect, it } from 'vitest'
import { canBrowseApks, canReadApplication, resolveAppDiagnosticsAccess } from './applications'
import { resolveDeviceConfigAccess, resolveDeviceSettingsAccess } from './device-config'
import { canAccessExternalDevices, canTargetExternalDevice, canUseExternalDevice } from './external-devices'
import { canConfigureEgress, canUseEgressGateways, mayUseEgressGateways, showsEgressRoute } from './network'
import { ownedViewerCapabilities, viewerCapabilitiesFor, viewerCapabilitiesLost } from './viewer-capabilities'
import {
  canInspectWorkflowRuns,
  canRunAiAgent,
  canSaveAgentWorkflow,
  canViewFullWorkflowTrace,
  resolveRunLaunchAccess
} from './workflows'
import type { PermissionId, PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

const grant = (...ids: PermissionId[]): PermissionMap => Object.fromEntries(ids.map(id => [id, true]))
const features =
  (...keys: FeatureFlagKey[]) =>
  (key: FeatureFlagKey) =>
    keys.includes(key)
const bools = [false, true] as const

describe('workflow composites', () => {
  it.each(bools.flatMap(run => bools.map(manage => [run, manage] as const)))(
    'inspects runs only with run and manage (run=%s, manage=%s)',
    (run, manage) => {
      const permissions = { 'automations:run': run, 'automations:manage': manage }
      expect(canInspectWorkflowRuns(permissions)).toBe(run && manage)
      expect(canViewFullWorkflowTrace(permissions)).toBe(manage)
    }
  )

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

  it('resolves run launch access from single permissions', () => {
    expect(resolveRunLaunchAccess({})).toEqual({ canStart: false, canSwitchProfile: false, canDeleteProfiles: false })
    expect(
      resolveRunLaunchAccess(grant('applications:start', 'applications:switch-profile', 'applications:delete'))
    ).toEqual({ canStart: true, canSwitchProfile: true, canDeleteProfiles: true })
    expect(resolveRunLaunchAccess(grant('applications:switch-profile'))).toEqual({
      canStart: false,
      canSwitchProfile: true,
      canDeleteProfiles: false
    })
  })
})

describe('application composites', () => {
  it.each(bools.flatMap(create => bools.map(update => [create, update] as const)))(
    'browses APKs with create or update-apk (create=%s, update=%s)',
    (create, update) => {
      expect(canBrowseApks({ 'applications:create': create, 'applications:update-apk': update })).toBe(create || update)
    }
  )

  it.each([
    [false, 'me', true],
    [false, 'other', false],
    [false, null, false],
    [true, 'other', true],
    [true, null, true]
  ] as const)('reads an application (admin=%s, owner=%s) -> %s', (isPlatformAdmin, owner, expected) => {
    expect(canReadApplication({ isPlatformAdmin, ownerUserId: 'me' }, owner)).toBe(expected)
  })

  it.each(bools.flatMap(logs => bools.flatMap(details => bools.map(foreign => [logs, details, foreign] as const))))(
    'resolves diagnostics (logs=%s, details=%s, foreign=%s)',
    (logs, details, foreign) => {
      const access = resolveAppDiagnosticsAccess(
        { 'applications:view-logs': logs, 'applications:view-backend-details': details },
        foreign
      )
      expect(access).toEqual({
        canViewLogs: logs && !foreign,
        canViewDetails: details,
        canDiagnose: details || (!foreign && logs)
      })
    }
  )
})

describe('network composites', () => {
  it.each(bools.flatMap(firewall => bools.map(configure => [firewall, configure] as const)))(
    'configures egress with the Firewall feature and permission (firewall=%s, configure=%s)',
    (firewall, configure) => {
      const isEnabled = firewall ? features('feature.firewall') : features()
      expect(canConfigureEgress({ 'applications:configure-egress': configure }, isEnabled)).toBe(firewall && configure)
    }
  )

  it.each(bools.flatMap(feature => bools.flatMap(configure => bools.map(use => [feature, configure, use] as const))))(
    'uses egress gateways (feature=%s, configure=%s, use=%s)',
    (feature, configure, use) => {
      const permissions = { 'applications:configure-egress': configure, 'applications:use-egress-gateways': use }
      const isEnabled = feature ? features('feature.egress-gateways') : features()
      expect(mayUseEgressGateways(permissions)).toBe(configure && use)
      expect(canUseEgressGateways(permissions, isEnabled)).toBe(feature && configure && use)
    }
  )

  it.each([
    [false, null, false],
    [false, {}, true],
    [true, null, true],
    [true, {}, true]
  ] as const)('shows the egress route (feature=%s, route=%o) -> %s', (feature, egressRoute, expected) => {
    const isEnabled = feature ? features('feature.egress-gateways') : features()
    expect(showsEgressRoute(isEnabled, { egressRoute })).toBe(expected)
  })
})

describe('device configuration access', () => {
  it('denies everything without permissions or features', () => {
    expect(resolveDeviceConfigAccess({}, features())).toEqual({
      canChangeBaseImage: false,
      canChangeContainerArgs: false,
      canChangeResources: false,
      canChangeSessionLimit: false,
      canUseInternet: false,
      firewallEnabled: false,
      canConfigureEgress: false,
      egressGatewaysEnabled: false,
      canUseEgressGateways: false,
      networkAccessEditable: false,
      egressGatewaysSelectable: false
    })
  })

  it('keeps raw permissions apart from what can be changed now', () => {
    const permissions = grant('applications:configure-egress', 'applications:use-egress-gateways')
    expect(resolveDeviceConfigAccess(permissions, features())).toMatchObject({
      canConfigureEgress: true,
      canUseEgressGateways: true,
      networkAccessEditable: false,
      egressGatewaysSelectable: false
    })
    expect(
      resolveDeviceConfigAccess(permissions, features('feature.firewall', 'feature.egress-gateways'))
    ).toMatchObject({ networkAccessEditable: true, egressGatewaysSelectable: true })
    expect(
      resolveDeviceConfigAccess(grant('applications:use-egress-gateways'), features('feature.egress-gateways'))
    ).toMatchObject({ canUseEgressGateways: true, egressGatewaysSelectable: false })
  })

  it('maps each settings permission to its flag', () => {
    expect(
      resolveDeviceSettingsAccess(
        grant(
          'applications:change-base-image',
          'applications:change-container-args',
          'applications:change-resources',
          'applications:change-session-limit'
        )
      )
    ).toEqual({
      canChangeBaseImage: true,
      canChangeContainerArgs: true,
      canChangeResources: true,
      canChangeSessionLimit: true
    })
    expect(resolveDeviceSettingsAccess(grant('applications:change-resources'))).toEqual({
      canChangeBaseImage: false,
      canChangeContainerArgs: false,
      canChangeResources: true,
      canChangeSessionLimit: false
    })
  })
})

describe('external device composites', () => {
  it.each(bools.flatMap(use => bools.map(enroll => [use, enroll] as const)))(
    'accesses external devices with use or enroll (use=%s, enroll=%s)',
    (use, enroll) => {
      expect(canAccessExternalDevices({ 'devices:use-external': use, 'devices:enroll-external': enroll })).toBe(
        use || enroll
      )
    }
  )

  it.each(bools.flatMap(admin => bools.map(use => [admin, use] as const)))(
    'uses an external device as an administrator or with use-external (admin=%s, use=%s)',
    (isPlatformAdmin, use) => {
      expect(canUseExternalDevice({ isPlatformAdmin, effectivePermissions: { 'devices:use-external': use } })).toBe(
        isPlatformAdmin || use
      )
    }
  )

  it.each([
    [false, 'me', 'wifi', true],
    [false, 'me', 'usb', false],
    [false, 'other', 'wifi', false],
    [true, 'me', 'usb', true],
    [true, 'other', 'usb', false],
    [true, 'other', 'wifi', false]
  ] as const)('targets (admin=%s, owner=%s, transport=%s) -> %s', (isPlatformAdmin, owner, transport, expected) => {
    expect(canTargetExternalDevice({ isPlatformAdmin, ownerUserId: 'me' }, { ownerUserId: owner, transport })).toBe(
      expected
    )
  })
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
