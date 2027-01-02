import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest'
import { z } from 'zod'

const okResponse = (body: unknown = { ok: true }) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })

describe('orchestrator request helpers', () => {
  beforeEach(() => {
    const fetchMock: MockedFunction<typeof fetch> = vi.fn(() => Promise.resolve(okResponse()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('rejects a response that does not match the schema and logs only issue paths', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      okResponse({ id: 'app-1', name: 42, secret: 'do-not-log', status: { currentStatus: 'mystery' } })
    )
    const { logger } = await import('@/server/observability/logger')
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
    const { emptyRequest } = await import('./request')
    const schema = z.object({
      id: z.string(),
      name: z.string(),
      status: z.object({ currentStatus: z.enum(['running', 'stopped']) })
    })

    try {
      await expect(
        emptyRequest('/devices/app-1?ownerUserId=user-1', schema, { headers: { 'x-request-id': 'bad-shape' } })
      ).rejects.toMatchObject({
        name: 'OrchestratorRequestError',
        message: 'The orchestrator returned an invalid response.',
        status: 502,
        requestId: 'bad-shape'
      })
      expect(logError).toHaveBeenCalledWith('orchestrator.invalid_response', {
        requestId: 'bad-shape',
        path: '/devices/app-1',
        method: 'GET',
        errorName: 'ZodError',
        issues: ['name: invalid_type', 'status.currentStatus: invalid_value']
      })
      expect(JSON.stringify(logError.mock.calls)).not.toContain('do-not-log')
      expect(JSON.stringify(logError.mock.calls)).not.toContain('mystery')
    } finally {
      logError.mockRestore()
    }
  })

  it('says whether the console, a token or an AI assistant asks', async () => {
    const { emptyRequest } = await import('./request')
    const { withOperationActor } = await import('@/server/auth/operation-actor')
    const ask = () => emptyRequest('/features', z.object({ ok: z.boolean() }))
    const owner = { ownerUserId: 'user-1', groupIds: [], isPlatformAdmin: false, permissions: {}, quotas: {} as never }
    await ask()
    await withOperationActor({ ...owner, tokenId: 'script', scopes: ['runs:start'] }, ask)
    await withOperationActor({ ...owner, tokenId: 'claude', scopes: ['runs:start'], assistant: 'claude' }, ask)
    const sources = vi
      .mocked(global.fetch)
      .mock.calls.map(([, init]) => new Headers(init?.headers).get('x-rebroid-request-source'))
    expect(sources).toEqual(['console', 'api-token', 'assistant:claude'])
  })

  it('rejects orchestrator API paths outside the API root', async () => {
    const { getOrchestratorApiUrl } = await import('./config')

    expect(() => getOrchestratorApiUrl('/../internal')).toThrow('Orchestrator API paths cannot escape the API root.')
    expect(() => getOrchestratorApiUrl('//internal')).toThrow('Orchestrator API paths must start with a single slash.')
  })

  it('rejects non-http orchestrator upstream URLs', async () => {
    const previousUrl = process.env.ORCHESTRATOR_API_URL
    process.env.ORCHESTRATOR_API_URL = 'file:///tmp/socket'
    const { getOrchestratorBaseUrl } = await import('./config')

    try {
      expect(() => getOrchestratorBaseUrl()).toThrow('ORCHESTRATOR_API_URL must use http or https.')
    } finally {
      if (previousUrl === undefined) {
        delete process.env.ORCHESTRATOR_API_URL
      } else {
        process.env.ORCHESTRATOR_API_URL = previousUrl
      }
    }
  })
})
