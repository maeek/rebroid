import { expect, it, vi } from 'vitest'
import { GET as history } from '@/app/api/bff/automations/runs/[runId]/events/route'
import { getCurrentUser } from '@/server/auth/authorization'
import { emptyRequest } from '@/server/orchestrator/request'

vi.mock('next/headers', () => ({ headers: () => new Headers({ origin: 'https://example.test' }) }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/orchestrator/request', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/request')>()),
  emptyRequest: vi.fn(),
  jsonRequest: vi.fn()
}))

const request = new Request('https://example.test/api/bff/automations/runs/run/events?after=2')

it.each(['  ', '.', '..'])('rejects an invalid run selector %j', async runId => {
  const response = await history(request, { params: Promise.resolve({ runId }) })
  expect(response.status).toBe(400)
  expect(getCurrentUser).not.toHaveBeenCalled()
  expect(emptyRequest).not.toHaveBeenCalled()
})
