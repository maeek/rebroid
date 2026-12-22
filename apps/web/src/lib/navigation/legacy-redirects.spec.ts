import { describe, expect, it } from 'vitest'
import { legacyRedirects } from './legacy-redirects.cjs'

// Mirrors how Next resolves a redirect: first matching rule wins, `:name` segments carry over,
// and the request's query string is appended to the destination's own.
function resolveRedirect(url: string) {
  const [pathname, search = ''] = url.split('?')
  const parts = pathname.split('/')
  for (const rule of legacyRedirects) {
    const pattern = rule.source.split('/')
    if (pattern.length !== parts.length) continue
    const params: Record<string, string> = {}
    const matches = pattern.every((segment: string, index: number) => {
      if (segment.startsWith(':')) {
        params[segment.slice(1)] = parts[index]
        return true
      }
      return segment === parts[index]
    })
    if (!matches) continue
    let destination = rule.destination.replace(/:(\w+)/g, (_, name: string) => params[name])
    if (search) destination += `${destination.includes('?') ? '&' : '?'}${search}`
    return { destination, permanent: rule.permanent }
  }
  return null
}

describe('legacy Machines redirects', () => {
  it.each([
    ['/devices', '/machines'],
    ['/devices?status=error&view=list', '/machines?status=error&view=list'],
    ['/devices/new', '/machines/new/android'],
    ['/devices/new?kind=managed&apk=apk-1', '/machines/new/android?kind=managed&apk=apk-1'],
    ['/devices/external', '/machines?source=external'],
    ['/devices/external/phone-1', '/machines/external/phone-1'],
    ['/devices/external/phone-1?view=connection', '/machines/external/phone-1?view=connection'],
    ['/devices/app-1', '/machines/android/app-1'],
    ['/devices/app-1?view=workflows&run=r1', '/machines/android/app-1?view=workflows&run=r1'],
    ['/apks', '/registry'],
    ['/apks?apk=apk-1', '/registry?apk=apk-1'],
    ['/admin/apk-review', '/registry?view=review'],
    ['/admin/apk-review?status=blocked&app=app-1', '/registry?view=review&status=blocked&app=app-1'],
    ['/virtual-machines/machines/local/vm-1?view=health', '/machines/vm/local/vm-1?view=health'],
    ['/virtual-machines/machines/local/vm-1/xml', '/machines/vm/local/vm-1/xml']
  ])('sends %s permanently to %s', (from, to) => {
    expect(resolveRedirect(from)).toEqual({ destination: to, permanent: true })
  })

  it('keeps the older /apps and viewer aliases pointed at the new routes', () => {
    expect(resolveRedirect('/apps/app-1?view=network')?.destination).toBe('/machines/android/app-1?view=network')
    expect(resolveRedirect('/viewer/devices/external/p1')?.destination).toBe('/machines/external/p1')
  })

  it('keeps the administration list of virtual machines', () => {
    expect(resolveRedirect('/virtual-machines/machines?host=lab-1')).toBeNull()
  })

  it('has no destination that points back at an old path', () => {
    for (const rule of legacyRedirects) expect(rule.destination).not.toMatch(/^\/devices/)
  })
})
