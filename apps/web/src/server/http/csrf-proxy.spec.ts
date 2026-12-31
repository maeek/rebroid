import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { POST as uploadApk } from '@/app/api/apks/upload/route'
import { POST as uploadContainerFile } from '@/app/api/bff/container-workspaces/[id]/files/upload/route'
import { POST as uploadRuntimeFile } from '@/app/api/bff/devices/[id]/runtime/files/upload/route'
import { POST as uploadDesktopFile } from '@/app/api/bff/remote-desktops/[id]/sessions/[sessionId]/files/upload/route'
import { POST as uploadConnectionFile } from '@/app/api/bff/virtual-machines/machines/[hostId]/[uuid]/connections/[id]/sessions/[sessionId]/files/upload/route'
import { POST as uploadBuildContext } from '@/app/api/runtime-images/build-context/upload/route'
import { config, proxy } from '../../proxy'
import { csrfRequestIsAllowed, rejectCrossOriginRequest } from './csrf'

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

  it.each([
    ['/api/apks/upload', uploadApk],
    ['/api/runtime-images/build-context/upload', uploadBuildContext],
    ['/api/bff/devices/id/runtime/files/upload', uploadRuntimeFile],
    ['/api/bff/container-workspaces/id/files/upload', uploadContainerFile],
    ['/api/bff/remote-desktops/id/sessions/session/files/upload', uploadDesktopFile],
    ['/api/bff/virtual-machines/machines/lab/uuid/connections/id/sessions/session/files/upload', uploadConnectionFile]
  ] as const)('streams %s outside Proxy while retaining the CSRF check', async (url, upload) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: `${url}/` })).toBe(false)
    for (const origin of [undefined, 'https://other.example']) {
      const headers = { cookie: 'session=value', ...(origin && { origin }) }
      const input = new NextRequest('https://rebroid.example' + url, { method: 'POST', headers, body: 'fixture' })
      const response = await upload(input, {
        params: Promise.resolve({ id: 'id', hostId: 'lab', uuid: 'uuid', sessionId: 'session' })
      })
      expect(response.status).toBe(403)
      await expect(response.json()).resolves.toMatchObject({ error: { message: 'Cross-origin request rejected.' } })
      expect(input.bodyUsed).toBe(false)
    }
    expect(
      rejectCrossOriginRequest(request(url, { cookie: 'session=value', origin: 'https://rebroid.example' }))
    ).toBeNull()
  })

  it.each(['/api/auth/sign-in', '/api/auth/sign-out', '/login', '/machines'])(
    'covers sign-in, sign-out and Server Actions as well: %s',
    path => {
      const origin = 'https://rebroid.example'
      expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true)
      expect(csrfRequestIsAllowed(request(path, { origin, cookie: 'session=value' }))).toBe(true)
      expect(csrfRequestIsAllowed(request(path, { cookie: 'session=value' }))).toBe(false)
      for (const foreign of ['https://evil.example', 'http://rebroid.example', 'null'])
        expect(csrfRequestIsAllowed(request(path, { origin: foreign }))).toBe(false)
    }
  )

  it('lets programs without a cookie and webhooks through', () => {
    expect(csrfRequestIsAllowed(request('/api/bff/preferences/ui-settings'))).toBe(true)
    expect(csrfRequestIsAllowed(request('/hooks/secret', { origin: 'https://sender.example' }))).toBe(true)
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
