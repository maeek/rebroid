import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  administrationSections,
  isRecentAppVisible,
  adminDestinationActive,
  workspaceDestinationActive,
  workspaceDestinations,
  type NavigationLabels
} from './protected-navigation-config'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'shell.navigation' })
const labels: NavigationLabels = { page: key => t(`pages.${key}`), group: key => t(`groups.${key}`) }

const operator = { name: 'Operator', avatarDataUrl: null, isPlatformAdmin: false }
describe('workspace destinations', () => {
  it('orders the authorized operator tasks before administration', () => {
    const admin = { ...operator, isPlatformAdmin: true, canBrowseApks: true, canManageWorkflows: true }
    expect(workspaceDestinations(admin, true, labels).map(item => item.href)).toEqual([
      '/',
      '/machines',
      '/registry',
      '/automations',
      '/admin'
    ])
    expect(workspaceDestinations(admin, true, labels, 'bottom-bar').map(item => item.href)).toEqual([
      '/machines',
      '/automations'
    ])
    expect(workspaceDestinations(operator, true, labels).map(item => item.href)).toEqual(['/', '/machines'])
    expect(workspaceDestinations(admin, true, labels).map(item => item.name)).toEqual([
      'Overview',
      'Machines',
      'Registry',
      'Workflows',
      'Administration'
    ])
  })
  it('preserves active-run inspection and delegated APK review', () => {
    const reviewer = { ...operator, canReviewApks: true, canInspectRuns: true }
    expect(workspaceDestinations(reviewer, false, labels).map(item => item.href)).toEqual([
      '/',
      '/machines',
      '/registry',
      '/automations/runs/active',
      '/registry?view=review'
    ])
    expect(workspaceDestinations(reviewer, false, labels, 'bottom-bar').map(item => item.href)).toEqual([
      '/machines',
      '/automations/runs/active'
    ])
    expect(
      administrationSections(reviewer, () => true, labels).flatMap(group => group.items.map(item => item.name))
    ).toEqual(['APK review'])
    expect(workspaceDestinations(reviewer, false, labels).find(item => item.administration)?.href).toBe(
      '/registry?view=review'
    )
  })
  it('regroups administration by backend and concern', () => {
    const sections = administrationSections({ ...operator, isPlatformAdmin: true }, () => false, labels)
    expect(sections.map(group => group.label)).toEqual(['System', 'Security'])
    expect(sections.flatMap(group => group.items.map(item => item.href))).not.toContain('/security/firewall')
    const all = administrationSections({ ...operator, isPlatformAdmin: true }, () => true, labels)
    expect(all.map(group => group.label)).toEqual([
      'Docker',
      'Virtual machines',
      'Android',
      'Networking',
      'System',
      'Integrations',
      'Security'
    ])
    const pick = (label: string) => all.find(group => group.label === label)?.items.map(item => [item.name, item.href])
    expect(pick('Android')).toEqual([
      ['Defaults', '/platform/runtime'],
      ['Sessions', '/platform/casting'],
      ['Viewer defaults', '/platform/console'],
      ['External devices (ADB)', '/platform/external-adb']
    ])
    expect(pick('System')?.slice(0, 2)).toEqual([
      ['System info', '/platform'],
      ['System metrics', '/platform/services']
    ])
    expect(pick('Security')?.map(item => item[1])).toEqual([
      '/security/users',
      '/security/groups',
      '/security/account-policy',
      '/security/audit-log',
      '/security/security-audit'
    ])
    expect(all.map(group => group.label)).not.toContain('Review and audit')
    expect(workspaceDestinationActive('/machines/external/phone', '/machines')).toBe(true)
    expect(workspaceDestinationActive('/platform/services', '/admin')).toBe(true)
    expect(adminDestinationActive('/platform/services', '/platform')).toBe(false)
  })
  it('hides the Docker and Android groups while their features are off', () => {
    const admin = { ...operator, isPlatformAdmin: true }
    const groups = (off: string[]) =>
      administrationSections(admin, feature => !off.includes(feature), labels).map(group => group.label)
    expect(groups(['feature.docker'])).not.toContain('Docker')
    expect(groups(['feature.docker'])).toContain('Android')
    expect(groups(['feature.android'])).not.toContain('Android')
    expect(groups(['feature.android'])).toContain('Docker')
    const android = administrationSections(admin, feature => feature !== 'feature.external-devices', labels).find(
      group => group.label === 'Android'
    )
    expect(android?.items.map(item => item.href)).not.toContain('/platform/external-adb')
  })
  it('leaves APK review to the Registry for an administrator and links it for a reviewer only', () => {
    const admin = { ...operator, isPlatformAdmin: true, canReviewApks: true }
    const hrefs = administrationSections(admin, () => true, labels).flatMap(group => group.items.map(item => item.href))
    expect(hrefs).not.toContain('/registry?view=review')
    const reviewer = administrationSections({ ...operator, canReviewApks: true }, () => true, labels)
    expect(reviewer.flatMap(group => group.items.map(item => item.href))).toEqual(['/registry?view=review'])
  })
  it('shows the Registry to anyone who can browse or review packages', () => {
    const hrefs = (user: object) => workspaceDestinations({ ...operator, ...user }, false, labels).map(i => i.href)
    expect(hrefs({ canBrowseApks: true })).toContain('/registry')
    expect(hrefs({ canReviewApks: true })).toContain('/registry')
    expect(hrefs({})).not.toContain('/registry')
  })
  it('groups network policy under Networking and keeps Docker networks under Docker', () => {
    const sections = administrationSections({ ...operator, isPlatformAdmin: true }, () => true, labels)
    const networking = sections.find(group => group.label === 'Networking')
    expect(networking?.items.map(item => [item.name, item.href])).toEqual([
      ['Firewall', '/security/firewall'],
      ['Egress gateways', '/security/egress-gateways']
    ])
    expect(sections.find(group => group.label === 'Docker')?.items.map(item => item.href)).toContain(
      '/runtime/networks'
    )
    const withoutGateways = administrationSections(
      { ...operator, isPlatformAdmin: true },
      feature => feature !== 'feature.egress-gateways',
      labels
    )
    expect(withoutGateways.find(group => group.label === 'Networking')?.items.map(item => item.name)).toEqual([
      'Firewall'
    ])
  })
  describe('virtual machines group', () => {
    const admin = { ...operator, isPlatformAdmin: true }
    const vm = (user: typeof admin | typeof operator, on: boolean) =>
      administrationSections(user, feature => on || feature !== 'feature.virtual-machines', labels)
        .find(group => group.label === 'Virtual machines')
        ?.items.map(item => item.href)
    it('hides the whole group, Hosts included, while the flag is off', () => {
      expect(vm(admin, false)).toBeUndefined()
    })
    it('shows Hosts, Machines, Networks, Storage pools and Templates when the flag is on', () => {
      expect(vm(admin, true)).toEqual([
        '/virtual-machines/hosts',
        '/virtual-machines/machines',
        '/virtual-machines/networks',
        '/virtual-machines/storage-pools',
        '/virtual-machines/templates'
      ])
    })
    it('is hidden from a reviewer and a plain user with the flag on or off', () => {
      const reviewer = { ...operator, canReviewApks: true }
      for (const on of [true, false]) {
        expect(vm(reviewer, on)).toBeUndefined()
        expect(vm(operator, on)).toBeUndefined()
      }
      expect(administrationSections(reviewer, () => true, labels).map(group => group.label)).toEqual(['Security'])
      expect(administrationSections(operator, () => true, labels)).toEqual([])
    })
  })
})

describe('recent machines', () => {
  const flags =
    (...on: string[]) =>
    (feature: string) =>
      on.includes(feature)
  it('hides recent virtual machines while the flag is off', () => {
    expect(isRecentAppVisible({ vm: {} }, flags())).toBe(false)
    expect(isRecentAppVisible({ vm: {} }, flags('feature.virtual-machines'))).toBe(true)
  })
  it('keeps the external device rule and plain machines', () => {
    expect(isRecentAppVisible({}, flags())).toBe(true)
    expect(isRecentAppVisible({ connectionHref: '/x' }, flags())).toBe(false)
    expect(isRecentAppVisible({ connectionHref: '/x' }, flags('feature.external-devices'))).toBe(true)
  })
})
