import { beforeEach, expect, it, vi } from 'vitest'
import { GET as listRoute } from '@/app/api/bff/shortcuts/route'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { executeShortcut, validateShortcutExecution } from '@/server/orchestrator/automations/shortcut-execution'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getShortcut, listShortcuts, saveShortcut } from '@/server/persistence/workflow-shortcuts-repository'
import { runShortcutAction, saveShortcutAction } from './actions'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('shortcut-request') }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/shortcut-execution', () => ({
  executeShortcut: vi.fn(),
  validateShortcutExecution: vi.fn()
}))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({
  getShortcut: vi.fn(),
  saveShortcut: vi.fn(),
  listShortcuts: vi.fn()
}))

const saved = {
  id: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  name: 'Shop card',
  automationId: 'workflow',
  presentation: 'stay-here',
  target: { kind: 'managed', targetDeviceId: 'app', startPolicy: 'start-if-needed', profile: { binding: 'current' } }
} as WorkflowShortcut

beforeEach(() => {
  vi.mocked(requireAutomationUser).mockResolvedValue({ ownerUserId: 'owner', permissions: {} } as never)
  vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [{ key: 'feature.workflows', effective: true }] } as never)
  vi.mocked(listShortcuts).mockReturnValue([saved])
  vi.mocked(getShortcut).mockReturnValue(saved)
})

it('serves a scoped preview without resolving a target or allowing the client to choose an owner', async () => {
  const response = await listRoute(new Request('https://test/api/bff/shortcuts?scope=all&limit=3&owner=someone-else'))
  expect(response.status).toBe(200)
  expect(listShortcuts).toHaveBeenCalledWith('owner', 'managed', 3)
  expect(validateShortcutExecution).not.toHaveBeenCalled()
  expect(requireAutomationUser).toHaveBeenCalledWith('automations:run', 'api')
})

it('blocks operations while workflows are ineffective and rejects settings mixed with server-owned fields', async () => {
  expect(await saveShortcutAction(saved)).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(validateShortcutExecution).not.toHaveBeenCalled()
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    features: [{ key: 'feature.workflows', enabled: true, supported: true, effective: false }]
  } as never)
  expect(await runShortcutAction(saved.id, 1, saved.id)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(getShortcut).not.toHaveBeenCalled()
  expect(saveShortcut).not.toHaveBeenCalled()
})

it('reconstructs the launch from the exact stored revision and the authenticated account', async () => {
  const response = await runShortcutAction(saved.id, 1, saved.id)
  expect(response.ok).toBe(true)
  expect(getShortcut).toHaveBeenCalledWith('owner', { id: saved.id, revision: 1 })
  expect(executeShortcut).toHaveBeenCalledWith(
    expect.objectContaining({ ownerUserId: 'owner' }),
    saved,
    {
      shortcutId: saved.id,
      shortcutRevision: 1,
      invocationKey: saved.id
    },
    undefined
  )
})
