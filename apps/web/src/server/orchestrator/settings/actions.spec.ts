import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { deleteAutomationAiProvidersAction, setAutomationAiProvidersEnabledAction } from './actions'
import { orchestratorSettingsClient } from './client'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: () => Promise.resolve({ id: 'admin', name: 'Ada' }) }))
vi.mock('../shared', () => ({ revalidateOrchestratorSettingsPage: vi.fn() }))
vi.mock('./client', () => ({ orchestratorSettingsClient: { updateAiProvider: vi.fn(), deleteAiProvider: vi.fn() } }))

const client = vi.mocked(orchestratorSettingsClient)
let running = 0
let most = 0

const write = async (id: string) => {
  running += 1
  most = Math.max(most, running)
  await new Promise(resolve => setTimeout(resolve, 1))
  running -= 1
  if (id === 'broken') throw new Error('refused')
  return { id } as never
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  most = 0
  client.updateAiProvider.mockImplementation(write)
  client.deleteAiProvider.mockImplementation(write)
})

it.each([
  ['update', (ids: string[]) => setAutomationAiProvidersEnabledAction(ids, false), 'Could not update the AI provider.'],
  ['delete', deleteAutomationAiProvidersAction, 'Could not delete the AI provider.']
])('%s changes providers one at a time and keeps going after a failure', async (kind, action, message) => {
  await expect(action(['openai', 'broken', 'ollama'])).resolves.toMatchObject({
    ok: true,
    data: [{ ok: true }, { ok: false, error: { message } }, { ok: true }]
  })
  expect(most).toBe(1)
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.resourceId])).toEqual([
    [`settings.ai_provider.${kind}`, 'openai'],
    [`settings.ai_provider.${kind}`, 'ollama']
  ])
})
