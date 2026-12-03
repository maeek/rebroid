import { beforeEach, expect, it, vi } from 'vitest'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from './route'

vi.mock('@/server/orchestrator/automations/webhook-client', () => ({ webhookClient: { deliver: vi.fn() } }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
const capability = 'a'.repeat(43)
const request = (segment: string, init: RequestInit = {}) =>
  POST(new Request('https://web.test/hooks/' + segment, { method: 'POST', ...init }), {
    params: Promise.resolve({ capability: segment })
  })
beforeEach(() => {
  vi.mocked(webhookClient.deliver).mockReset()
})

it('accepts a bodyless request and returns only the delivery receipt', async () => {
  vi.mocked(webhookClient.deliver).mockResolvedValue({ deliveryId: 'delivery' })
  const response = await request('deliver', { headers: { 'x-rebroid-webhook-capability': capability } })
  expect(webhookClient.deliver).toHaveBeenCalledWith(capability, '', undefined, 'request-id', 'POST')
  expect(response.status).toBe(202)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({ deliveryId: 'delivery' })
})
it('enforces header, media and streamed body limits before sending data upstream', async () => {
  expect((await request('bad')).status).toBe(404)
  expect((await request(capability, { body: '{}' })).status).toBe(415)
  expect(
    (await request(capability, { headers: { 'content-type': 'application/json' }, body: 'x'.repeat(65537) })).status
  ).toBe(413)
  expect((await request(capability, { headers: { 'idempotency-key': 'x'.repeat(129) } })).status).toBe(400)
  expect(webhookClient.deliver).not.toHaveBeenCalled()
})
it('returns a stable error without forwarding private service diagnostics', async () => {
  vi.mocked(webhookClient.deliver).mockRejectedValue(new OrchestratorRequestError('private diagnostic', 409))
  const response = await request(capability, {
    headers: { 'content-type': 'application/json', 'x-github-delivery': 'release-event' },
    body: '{}'
  })
  expect(webhookClient.deliver).toHaveBeenCalledWith(capability, '{}', 'release-event', 'request-id', 'POST')
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ code: 'delivery_conflict', requestId: 'request-id' })
})

it.each(Object.entries({ GET, PUT, PATCH, DELETE, HEAD, OPTIONS }))(
  'preserves %s through the private proxy and filters the Allow header',
  async (method, handler) => {
    vi.mocked(webhookClient.deliver).mockRejectedValue(
      new OrchestratorRequestError('private', 405, 'id', {
        code: 'webhook_method_not_allowed',
        allowedMethods: ['POST', 'PATCH', 'PRIVATE']
      })
    )
    const response = await handler(
      new Request('https://web.test/hooks/deliver', {
        method,
        headers: { 'x-rebroid-webhook-capability': capability }
      }),
      { params: Promise.resolve({ capability: 'deliver' }) }
    )
    expect(webhookClient.deliver).toHaveBeenCalledWith(capability, '', undefined, 'request-id', method)
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST, PATCH')
    if (method === 'HEAD') expect(await response.text()).toBe('')
  }
)
