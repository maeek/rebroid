import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { loadWorkflowEditor } from './page-data.server'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn() }
}))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: false,
    permissions: { 'automations:manage': true, 'automations:run-ai': true }
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
})

it('opens a new draft for the signed-in owner without reading a workflow', async () => {
  await expect(loadWorkflowEditor()).resolves.toMatchObject({
    ok: true,
    data: {
      initialAutomation: null,
      initialCommands: [],
      draftOwnerUserId: 'owner',
      canUseAi: true,
      canManageAi: false
    }
  })
  expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
})

it('uses the not-found route for missing workflows before fetching commands', async () => {
  vi.mocked(orchestratorAutomationsClient.get).mockRejectedValue(new OrchestratorRequestError('Missing', 404, 'ref'))
  await expect(loadWorkflowEditor('gone')).rejects.toHaveProperty('digest', expect.stringContaining('404'))
  expect(orchestratorAutomationsClient.get).toHaveBeenCalledWith('owner', 'gone')
  expect(orchestratorAutomationsClient.listCommands).not.toHaveBeenCalled()
})

it('returns a support reference when only the command catalog is missing', async () => {
  vi.mocked(orchestratorAutomationsClient.listCommands).mockRejectedValue(
    new OrchestratorRequestError('internal', 404, 'ref')
  )
  const result = await loadWorkflowEditor()
  expect(result).toMatchObject({ ok: false, error: { code: 'not_found', requestId: result.requestId } })
  expect(result.requestId).toBeTruthy()
})

it('checks management access before either editor read', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ownerUserId: 'viewer', permissions: {} } as Awaited<
    ReturnType<typeof getCurrentUserContext>
  >)
  await expect(loadWorkflowEditor('id')).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
  expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.listCommands).not.toHaveBeenCalled()
})

it.each([
  { on: ['feature.android', 'feature.virtual-machines'], view: false, machineTypes: ['android'] },
  { on: ['feature.android'], machineTypes: ['android'] },
  { on: ['feature.virtual-machines'], machineTypes: ['virtual-machine'] },
  { on: ['feature.android', 'feature.virtual-machines'], machineTypes: ['android', 'virtual-machine'] }
])(
  'gives the types that are on and that the account may use, and AI drafts and the steps of every type with any of them: $on',
  async ({ on, view = true, machineTypes }) => {
    vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
      ownerUserId: 'owner',
      isPlatformAdmin: false,
      permissions: {
        'automations:manage': true,
        'automations:run-ai': true,
        'applications:control-viewer': true,
        'virtual-machines:view': view,
        'virtual-machines:start': true
      }
    })
    const command = (uses: string, needs: TargetCapability[]) => ({
      uses,
      needs,
      requiredPermissions: [],
      administratorOnly: false
    })
    vi.mocked(orchestratorAutomationsClient.listCommands, { partial: true, deep: true }).mockResolvedValue([
      command('android.tap', ['android']),
      command('machine.start', ['start']),
      command('debug.log', [])
    ])
    vi.mocked(loadFeatureFlags, { partial: true, deep: true }).mockResolvedValue({
      features: on.map(key => ({ key: key as 'feature.android', effective: true }))
    })
    const result = await loadWorkflowEditor()
    if (!result.ok) throw new Error(result.error.message)
    expect(result.data).toMatchObject({ machineTypes, canUseAi: true })
    expect(result.data.initialCommands).toHaveLength(view ? 3 : 2)
  }
)
