import { describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { runResponseRouteHandler, runRouteHandler } from './route-handler'

vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-1') }))

describe('runRouteHandler', () => {
  it('wraps results and failures in an ActionResult', async () => {
    const ok = await runRouteHandler(() => ({ value: 1 }))
    await expect(ok.json()).resolves.toEqual({ ok: true, data: { value: 1 }, requestId: 'request-1' })

    const failed = await runRouteHandler(() => {
      throw new PublicActionError('Nope.', { code: 'forbidden', status: 403 })
    })
    expect(failed.status).toBe(403)
    const body = (await failed.json()) as Record<string, unknown>
    expect(body).toMatchObject({ ok: false, error: { message: 'Nope.', code: 'forbidden' } })
    expect(body).not.toHaveProperty('message')
  })

  it('adds route headers to successes and failures', async () => {
    const ok = await runRouteHandler(() => 1, { headers: { 'cache-control': 'private, no-store' } })
    expect(ok.headers.get('cache-control')).toBe('private, no-store')
    expect(ok.headers.get('x-request-id')).toBe('request-1')

    const failed = await runRouteHandler(
      () => {
        throw new PublicActionError('Nope.', { code: 'forbidden', status: 403 })
      },
      { headers: { 'cache-control': 'no-store' } }
    )
    expect(failed.headers.get('cache-control')).toBe('no-store')
    expect(failed.headers.get('x-request-id')).toBe('request-1')
  })
})

describe('runResponseRouteHandler', () => {
  it('returns the route response unchanged apart from the request ID', async () => {
    const response = await runResponseRouteHandler(requestId => {
      expect(requestId).toBe('request-1')
      return new Response('a,b', { headers: { 'content-type': 'text/csv' } })
    })
    expect(response.headers.get('content-type')).toBe('text/csv')
    expect(response.headers.get('x-request-id')).toBe('request-1')
    await expect(response.text()).resolves.toBe('a,b')
  })

  it('reports catalog failures as a plain ActionResult', async () => {
    const response = await runResponseRouteHandler(
      () => {
        throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
      },
      { failureHeaders: () => ({ 'server-timing': 'step;dur=1' }) }
    )
    expect(response.status).toBe(401)
    expect(response.headers.get('server-timing')).toBe('step;dur=1')
    await expect(response.json()).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: { message: 'Sign in to continue.', code: 'unauthenticated', status: 401, requestId: 'request-1' }
    })
  })

  it('keeps raw upstream and internal messages out of the response', async () => {
    const upstream = await runResponseRouteHandler(
      () => {
        throw new OrchestratorRequestError('ENOENT /var/lib/rebroid/context', 400, 'upstream-1', {
          code: 'bad_request'
        })
      },
      { fallbackMessage: 'Upload failed.' }
    )
    expect(upstream.status).toBe(400)
    const upstreamBody = (await upstream.json()) as Record<string, unknown>
    expect(upstreamBody).toMatchObject({ error: { message: 'Upload failed.', code: 'validation' } })
    expect(upstreamBody).not.toHaveProperty('message')

    const internal = await runResponseRouteHandler(() => {
      throw new Error('SQLITE_BUSY: database is locked')
    })
    expect(internal.status).toBe(500)
    const body = JSON.stringify(await internal.json())
    expect(body).not.toContain('SQLITE')
  })
})
