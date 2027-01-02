import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateScheduledTaskAction } from './actions'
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
  orchestratorScheduledTasksClient: { create: vi.fn(), update: vi.fn(), get: vi.fn(), remove: vi.fn() }
}))

const machine = { hostId: 'local', uuid: 'a0000000-0000-4000-8000-000000000001' }
const task = {
  id: 't1',
  name: 'Start',
  actionType: 'start_virtual_machine',
  cronExpression: '0 7 * * *',
  payload: machine
}

describe('scheduled task actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orchestratorScheduledTasksClient.create).mockResolvedValue(task as never)
    vi.mocked(orchestratorScheduledTasksClient.update).mockResolvedValue(task as never)
  })

  it('checks a payload sent alone against the stored action', async () => {
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({ ...task, actionType: 'prune_images' } as never)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: machine } })).ok).toBe(false)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: { retentionDays: 5 } } })).ok).toBe(true)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: { hosts: ['local'] } } })).ok).toBe(true)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: { hosts: [] } } })).ok).toBe(false)
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({
      ...task,
      actionType: 'shut_down_virtual_machine'
    } as never)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: machine } })).ok).toBe(true)
  })
})
