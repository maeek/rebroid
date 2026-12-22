import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { authPageHref, requiredPasswordChangePath, safeReturnPath } from './auth-return-path'

const protectedPages = path.join(import.meta.dirname, '../../app/(protected)')

/** The first URL segments below a route folder: route groups add none of their own. */
const urlRoots = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory()) return []
    return entry.name.startsWith('(') ? urlRoots(path.join(folder, entry.name)) : [entry.name]
  })

describe('sign-in destinations', () => {
  it('returns to every console page root, so a new one cannot be missed', () => {
    // The setup screens are part of signing in; only MFA setup is a destination.
    const roots = urlRoots(protectedPages).filter(root => root !== 'setup')
    expect(roots).toEqual(expect.arrayContaining(['account', 'admin', 'machines', 'registry', 'viewer']))
    for (const root of roots) {
      expect(safeReturnPath(`/${root}`)).toBe(`/${root}`)
      expect(safeReturnPath(`/${root}/a/b?view=c`)).toBe(`/${root}/a/b?view=c`)
    }
  })

  it('carries the selected device and filters through both auth screens without framework query parameters', () => {
    const target = '/automations/workflows/inventory/runs?status=failed&targetDeviceId=lab+phone#recent'
    expect(safeReturnPath(target.replace('#recent', '&_rsc=next#recent'))).toBe(target)
    for (const screen of ['/login', requiredPasswordChangePath] as const) {
      expect(new URL(authPageHref(screen, target), 'https://console.test').searchParams.get('returnTo')).toBe(target)
    }
  })

  it.each([
    '//other.host/apps',
    '/\\other.host/apps',
    'https://other.host/apps',
    '/hooks/private',
    '/api/auth/signout',
    '/apps/../api/auth/signout',
    '/login',
    requiredPasswordChangePath
  ])('falls back for a destination outside the console pages', value => {
    expect(authPageHref('/login', value)).toBe('/login')
  })
})
