import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { fullPermissions } from '@/shared/permissions/permissions'
import { accountContext } from '@/test/orchestrator-fixtures'
import { orchestratorAutomationsClient } from '../../automations/client'
import { getCurrentUserContext } from '../../current-user'
import { orchestratorVirtualMachinesClient } from '../client'
import { stopMachineWorkflowAction } from './machine-workflow-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))
vi.mock('../../automations/client', () => ({
  orchestratorAutomationsClient: { listActiveRuns: vi.fn(), cancelRun: vi.fn() }
}))
vi.mock('../client', () => ({ orchestratorVirtualMachinesClient: { getMachine: vi.fn() } }))

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c02'
const run = (id: string, targetHostId: string) => ({
  id,
  targetKind: 'virtual-machine',
  targetHostId,
  targetDeviceId: uuid
})
const signIn = (isPlatformAdmin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ ownerUserId: 'admin-1', isPlatformAdmin }))

beforeEach(() => {
  vi.resetAllMocks()
  signIn(true)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin-1', username: 'admin' } as never)
  vi.mocked(orchestratorVirtualMachinesClient.getMachine).mockResolvedValue({
    machine: { hostId: 'lab', uuid, name: 'build', displayName: null, ownerUserId: 'alice' }
  } as never)
  vi.mocked(orchestratorAutomationsClient.listActiveRuns).mockResolvedValue([
    run('other', 'attic'),
    run('this', 'lab')
  ] as never)
})

describe('stop the workflow of a virtual machine', () => {
  it('cancels the run of the owner on this machine, not on one with its UUID on another host, and audits it', async () => {
    await expect(stopMachineWorkflowAction({ hostId: 'lab', uuid })).resolves.toMatchObject({
      ok: true,
      data: { stopped: true }
    })
    expect(orchestratorAutomationsClient.cancelRun).toHaveBeenCalledExactlyOnceWith('alice', 'this')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        action: 'virtual_machine.workflow_stop',
        resourceId: `lab/${uuid}`,
        details: { hostId: 'lab', runId: 'this', workflowOwnerUserId: 'alice' }
      })
    )
  })

  it('says that nothing ran', async () => {
    vi.mocked(orchestratorAutomationsClient.listActiveRuns).mockResolvedValue([])
    await expect(stopMachineWorkflowAction({ hostId: 'lab', uuid })).resolves.toMatchObject({
      ok: true,
      data: { stopped: false }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses everyone else', async () => {
    signIn(false)
    await expect(stopMachineWorkflowAction({ hostId: 'lab', uuid })).resolves.toMatchObject({ ok: false })
    expect(orchestratorAutomationsClient.cancelRun).not.toHaveBeenCalled()
  })
})
