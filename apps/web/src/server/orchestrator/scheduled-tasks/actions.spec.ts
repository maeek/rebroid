import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createScheduledTaskAction, updateScheduledTaskAction } from './actions'
import { orchestratorScheduledTasksClient } from './client'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/audit/actor-label', () => ({ auditActorLabel: () => 'admin' }))
vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: vi.fn(),
  requireAdmin: vi.fn(async () => ({ id: 'admin-1' }))
}))
vi.mock('./client', () => ({
  orchestratorScheduledTasksClient: { create: vi.fn(), update: vi.fn(), get: vi.fn() }
}))

const machine = { hostId: 'local', uuid: 'a0000000-0000-4000-8000-000000000001' }
const task = {
  id: 't1',
  name: 'Start',
  actionType: 'start_virtual_machine',
  cronExpression: '0 7 * * *',
  payload: machine
}
const request = { name: 'Start the build machine', cronExpression: '0 7 * * 1-5', actionType: 'start_virtual_machine' }

describe('scheduled task actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orchestratorScheduledTasksClient.create).mockResolvedValue(task as never)
    vi.mocked(orchestratorScheduledTasksClient.update).mockResolvedValue(task as never)
  })

  it.each(['start_virtual_machine', 'shut_down_virtual_machine'])(
    'accepts a machine payload for %s',
    async actionType => {
      const result = await createScheduledTaskAction({ ...request, actionType, enabled: true, payload: machine })
      expect(result.ok).toBe(true)
      expect(orchestratorScheduledTasksClient.create).toHaveBeenCalledWith(
        expect.objectContaining({ actionType, payload: machine })
      )
    }
  )

  it('rejects a machine action without a machine, with a malformed machine or with extra fields', async () => {
    const payloads = [
      undefined,
      null,
      {},
      { hostId: 'local' },
      { hostId: 'local', uuid: 'not-a-uuid' },
      { hostId: '', uuid: machine.uuid },
      { ...machine, danglingOnly: true }
    ]
    for (const payload of payloads) {
      const result = await createScheduledTaskAction({ ...request, enabled: true, payload } as never)
      expect(result.ok).toBe(false)
    }
    expect(orchestratorScheduledTasksClient.create).not.toHaveBeenCalled()
  })

  it('rejects a machine payload on any other action', async () => {
    const result = await createScheduledTaskAction({
      ...request,
      actionType: 'prune_images',
      enabled: true,
      payload: machine
    })
    expect(result.ok).toBe(false)
    expect(orchestratorScheduledTasksClient.create).not.toHaveBeenCalled()
  })

  it('keeps accepting cleanup payloads', async () => {
    const result = await createScheduledTaskAction({
      ...request,
      actionType: 'prune_images',
      enabled: true,
      payload: { danglingOnly: false }
    })
    expect(result.ok).toBe(true)
  })

  it('validates a machine on update when the action is sent with it', async () => {
    expect(
      (await updateScheduledTaskAction('t1', { actionType: 'shut_down_virtual_machine', payload: machine })).ok
    ).toBe(true)
    expect((await updateScheduledTaskAction('t1', { actionType: 'shut_down_virtual_machine', payload: {} })).ok).toBe(
      false
    )
    expect((await updateScheduledTaskAction('t1', { enabled: false })).ok).toBe(true)
  })

  it('checks a payload sent alone against the stored action', async () => {
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({ ...task, actionType: 'prune_images' } as never)
    expect((await updateScheduledTaskAction('t1', { payload: machine })).ok).toBe(false)
    expect((await updateScheduledTaskAction('t1', { payload: { retentionDays: 5 } })).ok).toBe(true)
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({
      ...task,
      actionType: 'shut_down_virtual_machine'
    } as never)
    expect((await updateScheduledTaskAction('t1', { payload: machine })).ok).toBe(true)
  })
})
