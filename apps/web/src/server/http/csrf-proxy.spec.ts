import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { proxy } from '../../proxy'
import { csrfRequestIsAllowed } from './csrf'

const request = (path: string, headers: Record<string, string> = {}, serverOrigin = 'https://rebroid.example') =>
  new NextRequest(`${serverOrigin}${path}`, { method: 'POST', headers })

describe('API CSRF boundary', () => {
  it('rejects cross-origin and origin-less cookie-authenticated mutations', () => {
    expect(
      csrfRequestIsAllowed(
        request('/api/bff/preferences/ui-settings', { cookie: 'session=value', origin: 'https://evil.example' })
      )
    ).toBe(false)
    expect(csrfRequestIsAllowed(request('/api/bff/preferences/ui-settings', { cookie: 'session=value' }))).toBe(false)
  })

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

  it('leaves NextAuth CSRF handling and non-cookie clients intact', () => {
    expect(csrfRequestIsAllowed(request('/api/auth/callback/credentials', { cookie: 'session=value' }))).toBe(true)
    expect(csrfRequestIsAllowed(request('/api/bff/preferences/ui-settings'))).toBe(true)
  })

  it('allows the same-origin terminal WebSocket on the container detail page', () => {
    const response = proxy(new NextRequest('https://rebroid.example:3443/admin/docker/containers/local/id/terminal'))
    expect(response.headers.get('content-security-policy')).toContain(
      "connect-src 'self' wss://rebroid.example:3443/terminal/docker/containers/"
    )
  })

  it.each([
    '/admin/docker/containers',
    '/admin/docker/containers/id/terminal',
    '/admin/docker/containers/local/id',
    '/admin/docker/containers/local/id/logs',
    '/admin/docker/containers/local/terminal',
    '/admin/docker/containers/0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90/id/terminal',
    '/machines/admin/docker/containers/local/id/terminal'
  ])('keeps the terminal WebSocket closed on %s', path => {
    const response = proxy(new NextRequest(`https://rebroid.example:3443${path}`))
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'self' data:;")
  })

  it('lets every page run the WebAssembly of Remote Desktop, and no other evaluated code', () => {
    const response = proxy(new NextRequest('https://rebroid.example:3443/viewer/vm/lab/id'))
    const policy = response.headers.get('content-security-policy') ?? ''
    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic' 'wasm-unsafe-eval';/)
    expect(policy).toContain("connect-src 'self' data:;")
    expect(policy).not.toContain("'unsafe-eval'")
  })
})
