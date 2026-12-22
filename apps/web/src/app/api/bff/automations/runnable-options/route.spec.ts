import { expect, it, vi } from 'vitest'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { GET } from './route'

vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listRunnableOptions: vi.fn() }
}))

it('leaves out workflows that a device cannot run', async () => {
  vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({ ownerUserId: 'owner' })
  vi.mocked(orchestratorAutomationsClient.listRunnableOptions, { partial: true, deep: true }).mockResolvedValue([
    { id: 'tap', machineInputs: [{ key: 'machine', type: 'android' }] },
    { id: 'start', machineInputs: [{ key: 'machine', type: 'virtual-machine' }] },
    { id: 'log', machineInputs: [{ key: 'machine', type: 'android' }] }
  ])
  const body = (await (await GET()).json()) as { data: { id: string }[] }
  expect(body.data.map(({ id }) => id)).toEqual(['tap', 'log'])
})
