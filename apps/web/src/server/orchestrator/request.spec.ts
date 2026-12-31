import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'

const okSchema = z.object({ ok: z.boolean() })

const okResponse = (body: unknown = { ok: true }) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })

const errorResponse = (body: unknown, status = 400) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })

const noContentResponse = () => new Response(null, { status: 204 })

const getFetchInit = () => {
  const fetchMock = global.fetch as MockedFunction<typeof fetch>
  return fetchMock.mock.calls.at(-1)?.[1] as RequestInit
}

describe('orchestrator request helpers', () => {
  beforeEach(() => {
    const fetchMock: MockedFunction<typeof fetch> = vi.fn(() => Promise.resolve(okResponse()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('does not send JSON content-type for bodyless DELETE requests', async () => {
    const { emptyRequest } = await import('./request')

    await emptyRequest('/platform/docker/hosts/local/networks/net-1', okSchema, { method: 'DELETE' })

    expect(getFetchInit().headers).toMatchObject({ accept: 'application/json' })
    expect(getFetchInit().headers).not.toHaveProperty('content-type')
  })

  it('handles no-content successful responses', async () => {
    const fetchMock: MockedFunction<typeof fetch> = vi.fn(() => Promise.resolve(noContentResponse()))
    vi.stubGlobal('fetch', fetchMock)
    const { requestVoid } = await import('./request')

    await expect(requestVoid('/settings/ai-providers/local-ollama', { method: 'DELETE' })).resolves.toBeUndefined()
  })

  it.each([noContentResponse(), new Response('  ')])('rejects an empty required JSON response', async response => {
    vi.mocked(global.fetch).mockResolvedValue(response)
    const { request } = await import('./request')

    await expect(
      request('/devices', { headers: new Headers({ 'x-request-id': 'required-json' }) }, okSchema)
    ).rejects.toMatchObject({
      status: 502,
      requestId: 'required-json'
    })
  })

  it('uses the response parser before returning data', async () => {
    const { request } = await import('./request')
    const parser = vi.fn(() => {
      throw new Error('Malformed DTO')
    })

    await expect(request('/devices', undefined, parser)).rejects.toMatchObject({ status: 502 })
    expect(parser).toHaveBeenCalledWith({ ok: true })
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

  it('ignores the body of void JSON requests', async () => {
    vi.mocked(global.fetch).mockResolvedValue(okResponse({ unexpected: true }))
    const { jsonRequestVoid } = await import('./request')

    await expect(jsonRequestVoid('/devices/revoke', 'POST', { ids: [] })).resolves.toBeUndefined()
    expect(getFetchInit()).toMatchObject({ method: 'POST', body: JSON.stringify({ ids: [] }) })
  })

  it('maps a timeout while reading the body to an upstream timeout with the request ID', async () => {
    const deadline = new AbortController()
    const body = new ReadableStream({
      start(controller) {
        deadline.signal.addEventListener('abort', () => controller.error(new DOMException('Stopped', 'AbortError')))
      }
    })
    vi.mocked(global.fetch).mockResolvedValue(new Response(body))
    const { request } = await import('./request')
    const pending = request(
      '/devices',
      { signal: deadline.signal, headers: { 'x-request-id': 'body-timeout' } },
      okSchema
    )
    deadline.abort(new DOMException('Timed out', 'TimeoutError'))

    await expect(pending).rejects.toMatchObject({
      name: 'OrchestratorRequestError',
      status: 504,
      requestId: 'body-timeout'
    })
  })

  it('keeps the numbers of a refusal over disk space', async () => {
    const body = { code: 'host_disk_low', message: 'The server is full.', freeGb: 3.5, minimumGb: 10 }
    vi.mocked(global.fetch).mockResolvedValue(errorResponse(body, 507))
    const { request } = await import('./request')
    await expect(request('/devices', undefined, okSchema)).rejects.toMatchObject({
      status: 507,
      details: { code: 'host_disk_low', disk: { freeGb: 3.5, minimumGb: 10 } }
    })
  })

  it('keeps the code of a refusal whose other parts do not read, and any code it does not know', async () => {
    const body = { code: 'later_code', message: 7, fields: ['name', 7], retryable: 'yes', details: 'none' }
    vi.mocked(global.fetch).mockResolvedValue(
      new Response(JSON.stringify(body), { status: 409, statusText: 'Conflict' })
    )
    const { request } = await import('./request')
    await expect(request('/devices', undefined, okSchema)).rejects.toMatchObject({
      message: 'Conflict',
      details: { code: 'later_code', fields: ['name'], retryable: undefined, devices: undefined }
    })
  })

  it('names the refused parts of a machine definition', async () => {
    const errors = [
      { deviceId: 'disk-1', field: 'size', code: 'too_small' },
      { code: 'no_boot', field: 7 },
      { field: 'x' }
    ]
    vi.mocked(global.fetch).mockResolvedValue(errorResponse({ code: 'definition_invalid', message: 'No', errors }, 400))
    const { request } = await import('./request')
    await expect(request('/devices', undefined, okSchema)).rejects.toMatchObject({
      details: {
        definitionErrors: [
          { deviceId: 'disk-1', field: 'size', code: 'too_small' },
          { deviceId: null, field: null, code: 'no_boot' }
        ]
      }
    })
  })

  it.each(['<h1>Bad gateway</h1>', '"text"', 'null'])('says the status when the body is no error: %s', async body => {
    vi.mocked(global.fetch).mockResolvedValue(new Response(body, { status: 502, statusText: 'Bad Gateway' }))
    const { request } = await import('./request')
    await expect(request('/devices', undefined, okSchema)).rejects.toMatchObject({
      message: 'Bad Gateway',
      status: 502
    })
  })

  it('sends JSON content-type for JSON mutations', async () => {
    const { jsonRequest } = await import('./request')

    await jsonRequest('/devices/app-1', 'PATCH', { name: 'Work' }, okSchema)

    expect(getFetchInit().headers).toMatchObject({
      accept: 'application/json',
      'content-type': 'application/json'
    })
    expect(getFetchInit().body).toBe(JSON.stringify({ name: 'Work' }))
  })

  it('preserves the multipart boundary and body for streamed uploads', async () => {
    const { streamRequest } = await import('./request')
    const body = new ReadableStream<Uint8Array>()
    const contentType = 'multipart/form-data; boundary=upload-boundary'

    await streamRequest('/devices/app-1/runtime/data-files', 'POST', body, contentType, okSchema)

    expect(getFetchInit().headers).toMatchObject({ 'content-type': contentType })
    expect(getFetchInit()).toMatchObject({ body, duplex: 'half' })
  })

  it('gives streamed uploads an upload-sized deadline unless the caller sets one', async () => {
    const { streamRequest } = await import('./request')
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    try {
      await streamRequest(
        '/devices/app-1/runtime/data-files',
        'POST',
        new ReadableStream(),
        'application/zip',
        okSchema
      )
      expect(timeout).toHaveBeenLastCalledWith(5 * 60_000)
      await streamRequest('/apks', 'POST', new ReadableStream(), 'application/zip', okSchema, { timeoutMs: 5_000 })
      expect(timeout).toHaveBeenLastCalledWith(5_000)
    } finally {
      timeout.mockRestore()
    }
  })

  it('preserves the local validation error when fetch rejects a streaming request body', async () => {
    const { streamRequest } = await import('./request')
    const error = new PublicActionError('Upload too large', { code: 'validation', status: 413 })
    vi.mocked(global.fetch).mockRejectedValue(new TypeError('fetch failed', { cause: error }))

    await expect(streamRequest('/apks', 'POST', new ReadableStream(), 'multipart/form-data', okSchema)).rejects.toBe(
      error
    )
  })

  it('uses upstream validation messages when requests fail', async () => {
    const fetchMock: MockedFunction<typeof fetch> = vi.fn(() =>
      Promise.resolve(errorResponse({ message: ['name is required', 'name is too short'] }))
    )
    vi.stubGlobal('fetch', fetchMock)
    const { emptyRequest } = await import('./request')

    await expect(emptyRequest('/devices', okSchema)).rejects.toMatchObject({
      name: 'OrchestratorRequestError',
      message: 'name is required, name is too short',
      status: 400,
      requestId: expect.any(String) as string
    })
  })

  it('keeps the devices an egress gateway refusal names and drops malformed entries', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      errorResponse(
        {
          code: 'egress_gateway_in_use',
          message: 'Set these devices to Direct first: Signal.',
          details: {
            devices: [
              { id: 'app-1', name: 'Signal', kind: 'later' },
              { id: 'workspace-1', name: 'Kiosk', kind: 'workspace' },
              { id: 7 },
              'Other'
            ]
          }
        },
        409
      )
    )
    const { requestVoid } = await import('./request')

    await expect(requestVoid('/egress-gateways/gw-1', { method: 'DELETE' })).rejects.toMatchObject({
      status: 409,
      details: {
        code: 'egress_gateway_in_use',
        devices: [
          { id: 'app-1', name: 'Signal' },
          { id: 'workspace-1', name: 'Kiosk', kind: 'workspace' }
        ]
      }
    })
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
