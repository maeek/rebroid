import { describe, expect, it } from 'vitest'
import {
  administrationSections,
  adminDestinationActive,
  workspaceDestinationActive,
  workspaceDestinations
} from './protected-navigation-config'

const operator = { name: 'Operator', avatarDataUrl: null, isPlatformAdmin: false }
describe('workspace destinations', () => {
  it('orders the authorized operator tasks before administration', () => {
    const admin = { ...operator, isPlatformAdmin: true, canBrowseApks: true, canManageWorkflows: true }
    expect(workspaceDestinations(admin, true).map(item => item.href)).toEqual([
      '/devices',
      '/apks',
      '/automations',
      '/admin'
    ])
    expect(workspaceDestinations(admin, true, 'bottom-bar').map(item => item.href)).toEqual([
      '/devices',
      '/automations'
    ])
    expect(workspaceDestinations(operator, true).map(item => item.href)).toEqual(['/devices'])
  })
  it('preserves active-run inspection and delegated APK review', () => {
    const reviewer = { ...operator, canReviewApks: true, canInspectRuns: true }
    expect(workspaceDestinations(reviewer, false).map(item => item.href)).toEqual([
      '/devices',
      '/automations/runs/active',
      '/admin/apk-review'
    ])
    expect(workspaceDestinations(reviewer, false, 'bottom-bar').map(item => item.href)).toEqual([
      '/devices',
      '/automations/runs/active'
    ])
    expect(administrationSections(reviewer, () => true).flatMap(group => group.items.map(item => item.name))).toEqual([
      'APK review'
    ])
  })
  it('keeps health first, hides disabled features and resolves nested links', () => {
    const sections = administrationSections({ ...operator, isPlatformAdmin: true }, () => false)
    expect(sections[0].label).toBe('Server')
    expect(sections.flatMap(group => group.items.map(item => item.href))).not.toContain('/security/firewall')
    expect(workspaceDestinationActive('/devices/external/phone', '/devices')).toBe(true)
    expect(workspaceDestinationActive('/platform/services', '/admin')).toBe(true)
    expect(adminDestinationActive('/platform/services', '/platform')).toBe(false)
  })
  it('groups network policy under Networking and keeps Docker networks under Server', () => {
    const sections = administrationSections({ ...operator, isPlatformAdmin: true }, () => true)
    const networking = sections.find(group => group.label === 'Networking')
    expect(networking?.items.map(item => [item.name, item.href])).toEqual([
      ['Firewall', '/security/firewall'],
      ['Egress gateways', '/security/egress-gateways']
    ])
    expect(sections.find(group => group.label === 'Device settings')?.items.map(item => item.name)).not.toContain(
      'Firewall'
    )
    expect(sections.find(group => group.label === 'Server')?.items.map(item => item.href)).toContain(
      '/runtime/networks'
    )
    const withoutGateways = administrationSections(
      { ...operator, isPlatformAdmin: true },
      feature => feature !== 'feature.egress-gateways'
    )
    expect(withoutGateways.find(group => group.label === 'Networking')?.items.map(item => item.name)).toEqual([
      'Firewall'
    ])
    const withoutNetworking = administrationSections({ ...operator, isPlatformAdmin: true }, () => false)
    expect(withoutNetworking.map(group => group.label)).not.toContain('Networking')
  })
})
