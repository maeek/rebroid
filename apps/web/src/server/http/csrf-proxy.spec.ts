import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { config, proxy } from '../../proxy'
import { csrfRequestIsAllowed, rejectCrossOriginRequest } from './csrf'

const request = (path: string, headers: Record<string, string> = {}, serverOrigin = 'https://rebroid.example') =>
  new NextRequest(`${serverOrigin}${path}`, { method: 'POST', headers })

describe('API CSRF boundary', () => {
  it('accepts same-origin cookie-authenticated mutations', () => {
    expect(
      csrfRequestIsAllowed(
        request('/api/bff/preferences/ui-settings', { cookie: 'session=value', origin: 'https://rebroid.example' })
      )
    ).toBe(true)
  })

  it('rejects cross-origin and origin-less cookie-authenticated mutations', () => {
    expect(
      csrfRequestIsAllowed(
        request('/api/bff/preferences/ui-settings', { cookie: 'session=value', origin: 'https://evil.example' })
      )
    ).toBe(false)
    expect(csrfRequestIsAllowed(request('/api/bff/preferences/ui-settings', { cookie: 'session=value' }))).toBe(false)
  })

  it.each([{ 'next-router-prefetch': '1' }, { purpose: 'prefetch' }])(
    'runs the API proxy even with prefetch headers %j',
    headers => {
      expect(unstable_doesMiddlewareMatch({ config, url: '/api/bff/preferences/ui-settings', headers })).toBe(true)
      expect(unstable_doesMiddlewareMatch({ config, url: '/devices', headers })).toBe(false)
    }
  )

  it('accepts the public origin forwarded to the standalone server', () => {
    expect(
      csrfRequestIsAllowed(
        request(
          '/api/bff/platform/image-builds/gapps',
          {
            cookie: 'session=value',
            origin: 'https://rebroid.example:3443',
            'x-forwarded-host': 'rebroid.example:3443',
            'x-forwarded-proto': 'https'
          },
          'https://0.0.0.0:3101'
        )
      )
    ).toBe(true)
  })

  it.each(['/api/apks/upload', '/api/runtime-images/build-context/upload', '/api/bff/devices/id/runtime/files/upload'])(
    'streams %s outside Proxy while retaining the CSRF check',
    url => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false)
      expect(unstable_doesMiddlewareMatch({ config, url: `${url}/` })).toBe(false)
      expect(
        rejectCrossOriginRequest(request(url, { cookie: 'session=value', origin: 'https://other.example' }))?.status
      ).toBe(403)
      expect(
        rejectCrossOriginRequest(request(url, { cookie: 'session=value', origin: 'https://rebroid.example' }))
      ).toBeNull()
    }
  )

  it('leaves NextAuth CSRF handling and non-cookie clients intact', () => {
    expect(csrfRequestIsAllowed(request('/api/auth/callback/credentials', { cookie: 'session=value' }))).toBe(true)
    expect(csrfRequestIsAllowed(request('/api/bff/preferences/ui-settings'))).toBe(true)
  })

  it('allows the same-origin terminal WebSocket on the container detail page', () => {
    const response = proxy(new NextRequest('https://rebroid.example:3443/runtime/containers/id?view=terminal'))
    expect(response.headers.get('content-security-policy')).toContain(
      "connect-src 'self' wss://rebroid.example:3443/terminal/docker/containers/"
    )
  })

  it('returns rejected mutations through the shared operation-result contract', async () => {
    const response = proxy(
      request('/api/bff/platform/image-builds/gapps/cache', {
        cookie: 'session=value',
        origin: 'https://evil.example',
        'x-request-id': 'request-123'
      })
    )

    expect(response.status).toBe(403)
    expect(response.headers.get('x-request-id')).toBe('request-123')
    await expect(response.json()).resolves.toEqual({
      ok: false,
      requestId: 'request-123',
      error: {
        message: 'Cross-origin request rejected.',
        code: 'forbidden',
        status: 403,
        requestId: 'request-123'
      }
    })
  })
})
