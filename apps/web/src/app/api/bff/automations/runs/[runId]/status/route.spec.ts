import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { GET } from './route'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/automations/client', () => ({ orchestratorAutomationsClient: { getRun: vi.fn() } }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request') }))

const read = () => GET(new Request('https://test/status'), { params: Promise.resolve({ runId: 'run' }) })

beforeEach(() => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'automations:run': true }
  })
  vi.mocked(orchestratorAutomationsClient.getRun).mockReset()
  vi.mocked(orchestratorAutomationsClient.getRun, { partial: true }).mockResolvedValue({
    id: 'run',
    automationId: 'workflow',
    status: 'running',
    error: 'internal detail'
  })
})

it('answers with the status of an own run and nothing else', async () => {
  const response = await read()
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toMatchObject({ ok: true, data: { id: 'run', status: 'running' } })
  expect(JSON.stringify(await (await read()).json())).not.toContain('internal detail')
  expect(orchestratorAutomationsClient.getRun).toHaveBeenCalledWith('owner', 'run', expect.any(AbortSignal))
})

it('hides runs from an account that may not run workflows, and runs that belong to none', async () => {
  vi.mocked(orchestratorAutomationsClient.getRun, { partial: true }).mockResolvedValue({
    id: 'run',
    automationId: 'ephemeral-step-1',
    status: 'running'
  })
  expect((await read()).status).toBe(404)
  vi.mocked(orchestratorAutomationsClient.getRun).mockClear()
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  expect((await read()).status).toBe(404)
  expect(orchestratorAutomationsClient.getRun).not.toHaveBeenCalled()
})
