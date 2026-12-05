import { describe, expect, it } from 'vitest'
import { authPageHref, requiredPasswordChangePath, safeReturnPath } from './auth-return-path'

describe('sign-in destinations', () => {
  it('carries the selected device and filters through both auth screens without framework query parameters', () => {
    const target = '/automations/inventory/traces?status=failed&targetDeviceId=lab+phone#recent'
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
