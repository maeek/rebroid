import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const protectedRoot = resolve(process.cwd(), 'src/app/(protected)')

/** Pages that only send on to another page show nothing of their own. */
const indexRoutes = ['(standard)/automations', '(standard)/registry']

/** Pages that wait behind the loading state of the page above them, because they show the same frame or list. */
const coveredRoutes = [
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/inspect',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/logs',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/terminal',
  '(standard)/admin/(area)/docker/images/[hostId]/[id]/(image)/inspect',
  '(standard)/admin/(area)/docker/networks/[hostId]/[id]/inspect',
  '(standard)/admin/(area)/docker/volumes/[hostId]/[name]/inspect',
  '(standard)/registry/apks/[id]',
  '(standard)/machines/android/[slug]/(device)/activity',
  '(standard)/machines/android/[slug]/(device)/ai-agent',
  '(standard)/machines/android/[slug]/(device)/configuration',
  '(standard)/machines/android/[slug]/(device)/diagnostics',
  '(standard)/machines/android/[slug]/(device)/files',
  '(standard)/machines/android/[slug]/(device)/network',
  '(standard)/machines/android/[slug]/(device)/profiles',
  '(standard)/machines/android/[slug]/(device)/workflows',
  '(standard)/machines/containers/[id]/files',
  '(standard)/machines/external/[id]/(device)/activity',
  '(standard)/machines/external/[id]/(device)/ai-agent',
  '(standard)/machines/external/[id]/(device)/connection',
  '(standard)/machines/external/[id]/(device)/diagnostics',
  '(standard)/machines/external/[id]/(device)/workflows',
  '(standard)/machines/remote/[id]/files',
  '(standard)/machines/vm/[hostId]/[uuid]/activity',
  '(standard)/machines/vm/[hostId]/[uuid]/console',
  '(standard)/machines/vm/[hostId]/[uuid]/files',
  '(standard)/machines/vm/[hostId]/[uuid]/hardware',
  '(standard)/machines/vm/[hostId]/[uuid]/health',
  '(standard)/machines/vm/[hostId]/[uuid]/recovery',
  '(standard)/machines/vm/[hostId]/[uuid]/snapshots',
  '(standard)/machines/vm/[hostId]/[uuid]/workflows',
  '(standard)/machines/vm/[hostId]/[uuid]/xml'
]

const renderableRoutes = [
  '(standard)/registry/apks',
  '(standard)/registry/templates',
  '(standard)/machines/android/[slug]/(device)',
  '(standard)/machines/external/[id]/(device)',
  '(standard)/machines/containers/[id]',
  '(standard)/machines/new',
  '(standard)/machines/new/android',
  '(standard)/machines/new/container',
  '(standard)/machines/new/remote',
  '(standard)/machines/new/vm',
  '(standard)/machines/new/vm/custom',
  '(standard)/machines/remote/[id]',
  '(standard)/machines/vm/[hostId]/[uuid]',
  '(standard)/machines/(inventory)',
  '(standard)/automations/workflows/(catalog)',
  '(standard)/automations/workflows/new',
  '(standard)/automations/workflows/[id]',
  '(standard)/automations/workflows/[id]/runs/(history)',
  '(standard)/automations/workflows/[id]/runs/[run]',
  '(standard)/automations/runs',
  '(standard)/automations/runs/active',
  '(standard)/automations/schedules',
  '(standard)/automations/webhooks/(inventory)',
  '(standard)/automations/webhooks/[id]',
  '(standard)/help/api',
  '(standard)/admin/(overview)',
  '(standard)/admin/(area)/integrations/ai-providers/(providers)',
  '(standard)/admin/(area)/integrations/ai-providers/[providerId]',
  '(standard)/admin/(area)/system/backups',
  '(standard)/admin/(area)/android/display',
  '(standard)/admin/(area)/android/external-devices',
  '(standard)/admin/(area)/system/features',
  '(standard)/admin/(area)/system/logs',
  '(standard)/admin/(area)/android/viewer',
  '(standard)/admin/(area)/integrations/ocr',
  '(standard)/admin/(area)/android/defaults',
  '(standard)/admin/(area)/system/maintenance-tasks',
  '(standard)/admin/(area)/system/health/(connections)',
  '(standard)/admin/(area)/system/health/orchestrator',
  '(standard)/account/preferences',
  '(standard)/account/security',
  '(standard)/admin/(area)/docker/containers',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]',
  '(standard)/admin/(area)/docker/(engine)',
  '(standard)/admin/(area)/docker/images',
  '(standard)/admin/(area)/docker/images/[hostId]/[id]/(image)',
  '(standard)/admin/(area)/docker/images/build',
  '(standard)/admin/(area)/docker/images/build/custom',
  '(standard)/admin/(area)/docker/networks',
  '(standard)/admin/(area)/docker/networks/[hostId]/[id]',
  '(standard)/admin/(area)/docker/volumes',
  '(standard)/admin/(area)/docker/volumes/[hostId]/[name]',
  '(standard)/admin/(area)/security/account-policy',
  '(standard)/admin/(area)/security/audit-log',
  '(standard)/admin/(area)/networking/egress-gateways',
  '(standard)/admin/(area)/networking/firewall',
  '(standard)/admin/(area)/security/groups',
  '(standard)/admin/(area)/security/groups/[id]',
  '(standard)/admin/(area)/security/security-audit',
  '(standard)/admin/(area)/security/users',
  '(standard)/admin/(area)/security/users/[id]',
  '(standard)/admin/(area)/virtual-machines/hosts',
  '(standard)/admin/(area)/virtual-machines/hosts/[hostId]',
  '(standard)/admin/(area)/virtual-machines/hosts/[hostId]/settings',
  '(standard)/admin/(area)/virtual-machines/machines',
  '(standard)/admin/(area)/virtual-machines/networks',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/configuration',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/leases',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/machines',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/xml',
  '(standard)/admin/(area)/virtual-machines/storage-pools',
  '(standard)/admin/(area)/virtual-machines/storage-pools/[hostId]/[poolUuid]',
  '(standard)/admin/(area)/virtual-machines/templates',
  '(standard)/admin/(area)/virtual-machines/templates/[id]',
  '(standard)/admin/(area)/virtual-machines/templates/new',
  '(standard)/admin/(area)/workspaces',
  '(standard)/admin/(area)/workspaces/new',
  '(standard)/admin/(area)/workspaces/[id]',
  '(standard)/admin/(area)/workspaces/registries',
  '(standard)/admin/(area)/virtual-machines/storage-pools/[hostId]/[poolUuid]/volumes',
  'setup/password',
  'setup/usage',
  'viewer/containers/[id]',
  'viewer/devices/[id]',
  'viewer/remote/[id]',
  'viewer/vm/[hostId]/[uuid]'
] as const

describe('protected route loading contract', () => {
  it('covers every protected route with a loading state', () => {
    const discoveredRoutes = readdirSync(protectedRoot, { recursive: true, encoding: 'utf8' })
      .filter(path => path.endsWith('/page.tsx'))
      .map(path => path.slice(0, -'/page.tsx'.length))
    expect(discoveredRoutes.sort()).toEqual([...indexRoutes, ...coveredRoutes, ...renderableRoutes].sort())

    for (const route of renderableRoutes)
      expect(existsSync(resolve(protectedRoot, route, 'loading.tsx')), `${route} loading state`).toBe(true)
    for (const route of coveredRoutes)
      expect(existsSync(resolve(protectedRoot, route, '../loading.tsx')), `${route} loading state`).toBe(true)
  })

  it('scopes settings loaders to their destination instead of inheriting an index page fallback', () => {
    const settingsRoutes = renderableRoutes.filter(route =>
      /^\(standard\)\/admin\/\(area\)\/(?:android|networking|system|integrations)\//.test(route)
    )
    expect(settingsRoutes).not.toEqual([])

    for (const route of settingsRoutes) {
      const segments = route.split('/')
      for (let depth = 2; depth < segments.length; depth++) {
        const ancestor = segments.slice(0, depth).join('/')
        expect(existsSync(resolve(protectedRoot, ancestor, 'loading.tsx')), `${route} inherits ${ancestor}`).toBe(false)
      }
    }
  })

  it('keeps every administration page but the overview behind the administrator check', () => {
    const outside = renderableRoutes.filter(
      route => route.startsWith('(standard)/admin/') && !route.startsWith('(standard)/admin/(area)/')
    )
    expect(outside).toEqual(['(standard)/admin/(overview)'])

    const layout = readFileSync(resolve(protectedRoot, '(standard)/admin/(area)/layout.tsx'), 'utf8')
    expect(layout).toContain('await requireAdmin()')
  })

  it('scopes the workflow catalog fallback out of the workflow pages', () => {
    const root = resolve(protectedRoot, '(standard)/automations/workflows')
    expect(existsSync(resolve(root, 'loading.tsx'))).toBe(false)
    expect(existsSync(resolve(root, '(catalog)/loading.tsx'))).toBe(true)
  })

  it('keeps the machines inventory loader out of the detail and create routes', () => {
    const devices = resolve(protectedRoot, '(standard)/machines')
    expect(existsSync(resolve(devices, 'loading.tsx'))).toBe(false)
    expect(existsSync(resolve(devices, '(inventory)/loading.tsx'))).toBe(true)
  })
})
