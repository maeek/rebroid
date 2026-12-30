import { describe, expect, it } from 'vitest'
import {
  activeNavigationHref,
  areaNavigation,
  bottomBarNavigation,
  hasSearchableList,
  navigationGroups,
  searchablePages,
  sectionNavigation
} from './navigation'
import { pagePath } from './path'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ShellUser } from '@/shared/contracts/shell-user'

const operator: ShellUser = { name: 'Operator', avatarDataUrl: null, isPlatformAdmin: false }
const admin: ShellUser = {
  ...operator,
  isPlatformAdmin: true,
  canBrowseApks: true,
  permittedKinds: ['virtual-machine'],
  canManageWorkflows: true
}
const reviewer: ShellUser = { ...operator, canReviewApks: true, canInspectRuns: true }
const without =
  (...off: FeatureFlagKey[]) =>
  (feature: FeatureFlagKey) =>
    !off.includes(feature)
const all = without()

const hrefs = (items: { href: string }[]) => items.map(item => item.href)
const groups = (user: ShellUser, enabled: (feature: FeatureFlagKey) => boolean) =>
  Object.fromEntries(navigationGroups(user, enabled).map(group => [group.id, hrefs(group.items)]))

const workflowPages = ['/automations/workflows', '/automations/schedules', '/automations/webhooks', '/automations/runs']

describe('workspace pages', () => {
  it.each([
    ['administrator', admin, all, ['/machines', ...workflowPages, '/registry/apks', '/registry/templates', '/admin']],
    ['plain user', operator, all, ['/machines']],
    ['APK browser', { ...operator, canBrowseApks: true }, all, ['/machines', '/registry/apks']],
    ['reviewer who may inspect runs', reviewer, all, ['/machines', '/automations/runs/active', '/registry/apks']],
    [
      'administrator while Android is off',
      admin,
      without('feature.android'),
      ['/machines', ...workflowPages, '/registry/templates', '/admin']
    ],
    [
      'machine creator',
      { ...operator, permittedKinds: ['virtual-machine'] },
      all,
      ['/machines', '/registry/templates']
    ],
    [
      'machine creator while virtual machines are off',
      { ...operator, permittedKinds: ['virtual-machine'] },
      without('feature.virtual-machines'),
      ['/machines']
    ],
    ['workflow manager', { ...operator, canManageWorkflows: true }, all, ['/machines', ...workflowPages]],
    [
      'account that may connect assistants',
      { ...operator, canConnectAssistants: true },
      all,
      ['/machines', '/automations/mcp']
    ],
    [
      'account that may connect assistants while MCP is off',
      { ...operator, canConnectAssistants: true },
      without('feature.mcp'),
      ['/machines']
    ],
    [
      'administrator while MCP is off',
      { ...operator, isPlatformAdmin: true, canConnectAssistants: true },
      without('feature.mcp'),
      ['/machines', '/automations/mcp', '/registry/apks', '/admin']
    ],
    [
      'workflow manager while workflows are off',
      { ...operator, canManageWorkflows: true, canInspectRuns: true },
      without('feature.workflows'),
      ['/machines', '/automations/runs/active']
    ]
  ] as const)('lists the pages of the %s', (_, user, enabled, expected) => {
    const items = (
      ['/machines', '/automations/workflows', '/registry/apks', '/registry/templates', '/admin'] as const
    ).flatMap(path => areaNavigation(path, user, enabled))
    expect(hrefs(items)).toEqual(expected)
  })

  it('keeps machines and workflows in the bottom bar', () => {
    expect(hrefs(bottomBarNavigation(admin, all))).toEqual(['/machines', '/automations/workflows'])
    expect(hrefs(bottomBarNavigation(operator, all))).toEqual(['/machines'])
    expect(hrefs(bottomBarNavigation(reviewer, all))).toEqual(['/machines', '/automations/runs/active'])
  })
})

describe('administration groups', () => {
  it('lists every page under its group, in order', () => {
    expect(groups(admin, all)).toEqual({
      hosts: [],
      docker: [
        '/admin/docker/containers',
        '/admin/docker/images',
        '/admin/docker/networks',
        '/admin/docker/volumes',
        '/admin/docker/clean-up'
      ],
      virtualMachines: [
        '/admin/virtual-machines/machines',
        '/admin/virtual-machines/networks',
        '/admin/virtual-machines/storage-pools',
        '/admin/virtual-machines/templates'
      ],
      containerWorkspaces: ['/admin/workspaces/templates', '/admin/workspaces/registries'],
      android: [
        '/admin/android/defaults',
        '/admin/android/display',
        '/admin/android/viewer',
        '/admin/android/external-devices'
      ],
      networking: ['/admin/networking/firewall', '/admin/networking/egress-gateways'],
      system: [
        '/admin/system/health',
        '/admin/system/alerts',
        '/admin/system/features',
        '/admin/system/maintenance-tasks',
        '/admin/system/backups',
        '/admin/system/updates',
        '/admin/system/storage',
        '/admin/system/metrics',
        '/admin/system/logs'
      ],
      integrations: ['/admin/integrations/ai-providers', '/admin/integrations/ocr', '/admin/integrations/api-access'],
      security: [
        '/admin/security/users',
        '/admin/security/groups',
        '/admin/security/account-policy',
        '/admin/security/audit-log',
        '/admin/security/security-audit'
      ]
    })
    expect(navigationGroups(admin, all).find(group => group.id === 'docker')?.href).toBe('/admin/docker')
    expect(navigationGroups(admin, all).find(group => group.id === 'hosts')?.href).toBe('/admin/hosts')
    expect(navigationGroups(admin, all).filter(group => !group.href)).toEqual([])
  })

  it('keeps the hosts while Docker or virtual machines are on', () => {
    expect(groups(admin, without('feature.virtual-machines'))).toHaveProperty('hosts')
    expect(groups(admin, without('feature.docker'))).toHaveProperty('hosts')
    expect(groups(admin, without('feature.docker', 'feature.virtual-machines'))).not.toHaveProperty('hosts')
  })

  it('has none for other accounts', () => {
    for (const user of [operator, reviewer]) expect(navigationGroups(user, all)).toEqual([])
  })

  it('leaves out a group whose feature is off, and a page whose own feature is off', () => {
    expect(Object.keys(groups(admin, () => false))).toEqual(['system', 'integrations', 'security'])
    expect(groups(admin, without('feature.docker'))).not.toHaveProperty('docker')
    expect(groups(admin, without('feature.android'))).not.toHaveProperty('android')
    expect(groups(admin, without('feature.virtual-machines'))).not.toHaveProperty('virtualMachines')
    expect(groups(admin, without('feature.container-workspaces'))).not.toHaveProperty('containerWorkspaces')
    expect(groups(admin, without('feature.external-devices')).android).not.toContain('/admin/android/external-devices')
    expect(groups(admin, without('feature.egress-gateways')).networking).toEqual(['/admin/networking/firewall'])
    expect(hrefs(sectionNavigation('/admin/networking', admin, without('feature.firewall')))).toEqual([
      '/admin/networking/egress-gateways'
    ])
  })
})

describe('the current entry', () => {
  const listed = (['/automations/workflows', '/automations/runs', '/admin', '/admin/system/health'] as const).map(
    path => pagePath(path)
  )

  it.each([
    ['/automations/runs/active', '/automations/runs'],
    ['/automations/workflows/abc', '/automations/workflows'],
    ['/admin/system/health', '/admin/system/health'],
    ['/automationsx', undefined]
  ])('for %s is %s', (pathname, expected) => {
    expect(activeNavigationHref(pathname, listed)).toBe(expected)
  })
})

describe('search', () => {
  it('offers every listed page once', () => {
    const pages = hrefs(searchablePages(admin, all))
    expect(pages).toEqual([...new Set(pages)])
    expect(pages).toEqual(expect.arrayContaining(['/machines', '/admin', '/admin/docker', '/account/preferences']))
  })

  it('knows which lists it can search', () => {
    expect(hasSearchableList('/admin/docker/images')).toBe(true)
    expect(hasSearchableList('/automations/workflows/w-1/runs')).toBe(true)
    expect(hasSearchableList('/admin/docker/images/abc')).toBe(false)
    expect(hasSearchableList('/automations/workflows/w-1')).toBe(false)
    expect(hasSearchableList('/automations/workflows/w-1/runs/r-1')).toBe(false)
  })
})
