import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '../current-user'
import { readBusyMachines } from './busy-machines-query'
import { orchestratorAutomationsClient } from './client'

vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { listBusyMachines: vi.fn() } }))

const signIn = (isPlatformAdmin: boolean, permissions: Record<string, boolean>) =>
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin,
    permissions
  })
const machine = { targetKind: 'managed' as const, targetDeviceId: 'phone' }
const run = { id: 'run-1', automationId: 'flow-1', workflowName: 'Nightly', driver: 'workflow' as const }

beforeEach(() => {
  vi.mocked(orchestratorAutomationsClient.listBusyMachines)
    .mockReset()
    .mockResolvedValue([
      { ...machine, run },
      { ...machine, targetDeviceId: 'tablet', run: { ...run, workflowName: null, driver: 'assistant' } },
      { ...machine, targetDeviceId: 'other', run: null }
    ])
})

it('asks for every account only for an administrator, and links nothing that cannot be opened', async () => {
  signIn(true, {})
  const [stored] = await readBusyMachines()
  expect(orchestratorAutomationsClient.listBusyMachines).toHaveBeenCalledWith('owner', 'all')
  expect(stored?.run?.href).toBeNull()
})
