import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const protectedRoot = resolve(process.cwd(), 'src/app/(protected)')

const renderableRoutes = [
  '(standard)/admin',
  '(standard)/registry',
  '(standard)/machines/android/[slug]',
  '(standard)/machines/new',
  '(standard)/machines/new/android',
  '(standard)/machines/new/vm',
  '(standard)/machines/new/vm/custom',
  '(standard)/machines/vm/[hostId]/[uuid]',
  '(standard)/machines/vm/[hostId]/[uuid]/console',
  '(standard)/machines/vm/[hostId]/[uuid]/devices',
  '(standard)/machines/vm/[hostId]/[uuid]/xml',
  '(standard)/machines/(inventory)',
  '(standard)/machines/external/[id]',
  '(standard)/automations/(catalog)',
  '(standard)/automations/[id]',
  '(standard)/automations/[id]/traces',
  '(standard)/automations/create',
  '(standard)/automations/runs',
  '(standard)/automations/runs/active',
  '(standard)/automations/triggers',
  '(standard)/automations/webhooks/(inventory)',
  '(standard)/automations/webhooks/[id]',
  '(standard)/help/api',
  '(standard)/(overview)/platform',
  '(standard)/platform/ai/(providers)',
  '(standard)/platform/ai/[providerId]',
  '(standard)/platform/backups',
  '(standard)/platform/casting',
  '(standard)/platform/external-adb',
  '(standard)/platform/features',
  '(standard)/platform/logging',
  '(standard)/platform/console',
  '(standard)/platform/ocr',
  '(standard)/platform/runtime',
  '(standard)/platform/scheduler',
  '(standard)/platform/services/(connections)',
  '(standard)/preferences/general',
  '(standard)/preferences/security',
  '(standard)/runtime/containers',
  '(standard)/runtime/containers/[id]',
  '(standard)/runtime/docker',
  '(standard)/runtime/images',
  '(standard)/runtime/images/[id]',
  '(standard)/runtime/images/build',
  '(standard)/runtime/images/build/custom',
  '(standard)/runtime/networks',
  '(standard)/runtime/networks/[id]',
  '(standard)/runtime/volumes',
  '(standard)/runtime/volumes/[name]',
  '(standard)/security/account-policy',
  '(standard)/security/audit-log',
  '(standard)/security/egress-gateways',
  '(standard)/security/firewall',
  '(standard)/security/groups',
  '(standard)/security/groups/[id]',
  '(standard)/security/security-audit',
  '(standard)/security/users',
  '(standard)/security/users/[id]',
  '(standard)/virtual-machines/hosts',
  '(standard)/virtual-machines/hosts/[hostId]',
  '(standard)/virtual-machines/hosts/[hostId]/settings',
  '(standard)/virtual-machines/machines',
  '(standard)/virtual-machines/machines/[hostId]/[uuid]',
  '(standard)/virtual-machines/machines/[hostId]/[uuid]/console',
  '(standard)/virtual-machines/machines/[hostId]/[uuid]/devices',
  '(standard)/virtual-machines/machines/[hostId]/[uuid]/xml',
  '(standard)/virtual-machines/networks',
  '(standard)/virtual-machines/networks/[hostId]/[networkUuid]',
  '(standard)/virtual-machines/networks/[hostId]/[networkUuid]/configuration',
  '(standard)/virtual-machines/networks/[hostId]/[networkUuid]/leases',
  '(standard)/virtual-machines/networks/[hostId]/[networkUuid]/machines',
  '(standard)/virtual-machines/networks/[hostId]/[networkUuid]/xml',
  '(standard)/virtual-machines/storage-pools',
  '(standard)/virtual-machines/storage-pools/[hostId]/[poolUuid]',
  '(standard)/virtual-machines/templates',
  '(standard)/virtual-machines/templates/[id]',
  '(standard)/virtual-machines/templates/new',
  '(standard)/virtual-machines/storage-pools/[hostId]/[poolUuid]/volumes',
  'account/required-password-change',
  'account/usage-setup',
  'viewer/devices/[id]',
  'viewer/vm/[hostId]/[uuid]'
] as const

describe('protected route loading contract', () => {
  it('covers every protected route with a loading state', () => {
    const discoveredRoutes = readdirSync(protectedRoot, { recursive: true, encoding: 'utf8' })
      .filter(path => path.endsWith('/page.tsx'))
      .map(path => path.slice(0, -'/page.tsx'.length))
    expect(discoveredRoutes.sort()).toEqual([...renderableRoutes].sort())

    for (const route of renderableRoutes) {
      const pagePath = resolve(protectedRoot, route, 'page.tsx')
      const loadingPath = resolve(protectedRoot, route, 'loading.tsx')

      expect(existsSync(pagePath), `${route} page`).toBe(true)
      if (route === '(standard)/machines/external/[id]') {
        expect(existsSync(loadingPath)).toBe(false)
        continue
      }
      expect(existsSync(loadingPath), `${route} loading state`).toBe(true)
    }
  })

  it('scopes platform loaders to their destination instead of inheriting an index page fallback', () => {
    const platformRoutes = renderableRoutes.filter(route => route.startsWith('(standard)/platform/'))

    for (const route of platformRoutes) {
      const segments = route.split('/')
      for (let depth = 2; depth < segments.length; depth++) {
        const ancestor = segments.slice(0, depth).join('/')
        expect(existsSync(resolve(protectedRoot, ancestor, 'loading.tsx')), `${route} inherits ${ancestor}`).toBe(false)
      }
    }

    const layout = readFileSync(resolve(protectedRoot, '(standard)/platform/layout.tsx'), 'utf8')
    expect(layout).toContain('await requireAdmin()')
  })

  it('scopes the workflow catalog fallback so it cannot replace the trigger switcher', () => {
    const root = resolve(protectedRoot, '(standard)/automations')
    expect(existsSync(resolve(root, 'loading.tsx'))).toBe(false)
    expect(existsSync(resolve(root, '(catalog)/loading.tsx'))).toBe(true)
  })

  it('keeps the machines inventory loader out of the detail and create routes', () => {
    const devices = resolve(protectedRoot, '(standard)/machines')
    expect(existsSync(resolve(devices, 'loading.tsx'))).toBe(false)
    expect(existsSync(resolve(devices, '(inventory)/loading.tsx'))).toBe(true)
  })
})
