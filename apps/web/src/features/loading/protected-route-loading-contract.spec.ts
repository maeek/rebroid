import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const protectedRoot = resolve(import.meta.dirname, '../../app/(protected)')

/** Pages that only send on to another page show nothing of their own. */
const indexRoutes = [
  '(standard)/automations',
  '(standard)/registry',
  // Pages of links, which read nothing.
  '(standard)/admin/(area)/android',
  '(standard)/admin/(area)/integrations',
  '(standard)/admin/(area)/networking',
  '(standard)/admin/(area)/security',
  '(standard)/admin/(area)/system',
  '(standard)/admin/(area)/virtual-machines',
  '(standard)/admin/(area)/workspaces'
]

/** Pages that wait behind the loading state of the page above them, because they show the same frame or list. */
const coveredRoutes = [
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/configuration',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/inspect',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/logs',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/networks',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/processes',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/storage',
  '(standard)/admin/(area)/docker/containers/[hostId]/[id]/(container)/terminal',
  '(standard)/admin/(area)/docker/images/[hostId]/[id]/(image)/configuration',
  '(standard)/admin/(area)/docker/images/[hostId]/[id]/(image)/inspect',
  '(standard)/admin/(area)/docker/networks/[hostId]/[id]/(network)/configuration',
  '(standard)/admin/(area)/docker/networks/[hostId]/[id]/(network)/inspect',
  '(standard)/admin/(area)/docker/volumes/[hostId]/[name]/(volume)/inspect',
  '(standard)/admin/(area)/hosts/[hostId]/(host)/docker',
  '(standard)/admin/(area)/hosts/[hostId]/(host)/settings',
  '(standard)/admin/(area)/hosts/[hostId]/(host)/settings',
  '(standard)/admin/(area)/security/groups/[id]/(group)/permissions',
  '(standard)/admin/(area)/security/users/[id]/(user)/access',
  '(standard)/admin/(area)/security/users/[id]/(user)/sessions',
  '(standard)/admin/(area)/system/alerts/(alerts)/destinations',
  '(standard)/admin/(area)/system/alerts/(alerts)/rules',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/(network)/configuration',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/(network)/leases',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/(network)/machines',
  '(standard)/admin/(area)/virtual-machines/networks/[hostId]/[networkUuid]/(network)/xml',
  '(standard)/admin/(area)/virtual-machines/storage-pools/[hostId]/[poolUuid]/(pool)/volumes',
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
  '(standard)/machines/containers/[id]/workflows',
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

/** The loading state above these is that of their own frame, which the layout of the group keeps. */
const framedRoutes = ['(standard)/admin/(area)/system/alerts/(alerts)']

const pageRoutes = readdirSync(protectedRoot, { recursive: true, encoding: 'utf8' })
  .filter(path => path.endsWith('/page.tsx'))
  .map(path => path.slice(0, -'/page.tsx'.length))

/** Every other page has a loading state of its own. */
const renderableRoutes = pageRoutes.filter(route => !indexRoutes.includes(route) && !coveredRoutes.includes(route))

describe('protected route loading contract', () => {
  it('covers every protected route with a loading state', () => {
    expect(pageRoutes).toEqual(expect.arrayContaining([...indexRoutes, ...coveredRoutes]))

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
        if (framedRoutes.includes(route) && depth === segments.length - 1) continue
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
