import { beforeEach, expect, it, vi } from 'vitest'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { POST } from './route'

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
