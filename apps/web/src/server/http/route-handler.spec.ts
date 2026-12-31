import { describe, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { runResponseRouteHandler } from './route-handler'

vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-1') }))

describe('runResponseRouteHandler', () => {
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
