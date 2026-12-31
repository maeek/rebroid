import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import {
  createScheduledTaskAction,
  deleteScheduledTasksAction,
  setScheduledTasksEnabledAction,
  updateScheduledTaskAction
} from './actions'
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

  it.each(['clean_orphaned_vm_metadata', 'an_action_only_the_orchestrator_knows'])(
    'leaves it to the orchestrator whether there is an action %s',
    async actionType => {
      expect((await createScheduledTaskAction({ ...request, actionType, enabled: true, payload: null })).ok).toBe(true)
      expect(orchestratorScheduledTasksClient.create).toHaveBeenCalledWith(expect.objectContaining({ actionType }))
    }
  )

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
      (
        await updateScheduledTaskAction({
          id: 't1',
          input: { actionType: 'shut_down_virtual_machine', payload: machine }
        })
      ).ok
    ).toBe(true)
    expect(
      (await updateScheduledTaskAction({ id: 't1', input: { actionType: 'shut_down_virtual_machine', payload: {} } }))
        .ok
    ).toBe(false)
    expect((await updateScheduledTaskAction({ id: 't1', input: { enabled: false } })).ok).toBe(true)
  })

  it('checks a payload sent alone against the stored action', async () => {
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({ ...task, actionType: 'prune_images' } as never)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: machine } })).ok).toBe(false)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: { retentionDays: 5 } } })).ok).toBe(true)
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue({
      ...task,
      actionType: 'shut_down_virtual_machine'
    } as never)
    expect((await updateScheduledTaskAction({ id: 't1', input: { payload: machine } })).ok).toBe(true)
  })
})

it('changes several tasks in one request, each with its own check, audit record and result', async () => {
  const answer = (id: string) =>
    id === 'busy' ? Promise.reject(new Error('refused')) : Promise.resolve({ ...task, id } as never)
  vi.mocked(orchestratorScheduledTasksClient.update).mockImplementation(answer)
  vi.mocked(orchestratorScheduledTasksClient.remove).mockImplementation(answer)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const outcome = {
    ok: true,
    data: [
      { ok: true, data: { id: 'first' } },
      { ok: false },
      { ok: false, error: { code: 'validation' } },
      { ok: true, data: { id: 'last' } }
    ]
  }
  const ids = ['first', 'busy', '', 'last']

  vi.mocked(recordAuditEvent).mockClear()
  await expect(setScheduledTasksEnabledAction(ids, false)).resolves.toMatchObject(outcome)
  expect(orchestratorScheduledTasksClient.update).toHaveBeenCalledWith('first', { enabled: false })
  await expect(deleteScheduledTasksAction(ids)).resolves.toMatchObject(outcome)
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.resourceId])).toEqual([
    ['scheduled_task.update', 'first'],
    ['scheduled_task.update', 'last'],
    ['scheduled_task.delete', 'first'],
    ['scheduled_task.delete', 'last']
  ])
})
