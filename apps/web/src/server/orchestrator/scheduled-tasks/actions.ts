'use server'

import { createScheduledTaskSchema, scheduledTaskPayloadSchema } from '@rebroid/core/contracts/scheduled-tasks'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  isWorkflowHistoryRetentionTask,
  type SaveScheduledTaskInput,
  type ScheduledTask
} from '@/shared/contracts/scheduled-task'
import { pagePath } from '@/shared/navigation/path'
import { orchestratorScheduledTasksClient as client } from './client'
import { getWorkflowHistoryRetentionTask, toWorkflowHistoryRetention } from './workflow-history-retention'

type Admin = Awaited<ReturnType<typeof requireActingAdmin>>

const retentionMessage = 'Enter a whole number between 1 and 3,650 days.'
const { retentionDays } = scheduledTaskPayloadSchema.required().shape
const machineActionTypes = ['start_virtual_machine', 'shut_down_virtual_machine'] as const
const isMachineAction = (type: string) => machineActionTypes.some(machineType => machineType === type)
const machinePayload = scheduledTaskPayloadSchema.pick({ hostId: true, uuid: true }).required()
const cleanupPayload = scheduledTaskPayloadSchema
  .pick({ danglingOnly: true, retentionDays: true, hosts: true })
  .nullish()

/** The two machine actions need the machine and no other action takes one. */
const checkMachinePayload = ({ actionType, payload }: Partial<SaveScheduledTaskInput>, context: z.RefinementCtx) => {
  if (actionType === undefined) return
  const expected = isMachineAction(actionType) ? machinePayload : cleanupPayload
  if (!expected.safeParse(payload).success) {
    context.addIssue({ code: 'custom', path: ['payload'], message: 'The payload does not match the action.' })
  }
}
// The orchestrator knows the actions and refuses any other type, so a new one needs no list here.
const createTaskInput = createScheduledTaskSchema.superRefine(checkMachinePayload)
const updateTaskInput = z.object({
  id: actionId,
  input: createScheduledTaskSchema.partial().superRefine(checkMachinePayload)
})

function auditTask(
  admin: Admin,
  action: 'create' | 'update' | 'run' | 'delete',
  task: ScheduledTask,
  details?: Record<string, unknown>
) {
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: `scheduled_task.${action}`,
    resourceType: 'scheduled_task',
    resourceId: task.id,
    resourceLabel: task.name,
    details: { actionType: task.actionType, ...details }
  })
  return task
}

export const createScheduledTaskAction = serverAction({
  access: () => requireActingAdmin(),
  input: createTaskInput,
  failure: 'Could not create the maintenance task.',
  run: async (input, admin) => {
    const task = await client.create(input)
    return auditTask(admin, 'create', task, {
      cronExpression: task.cronExpression,
      ...(task.payload?.hosts && { hosts: task.payload.hosts })
    })
  }
})

async function updateTask(admin: Admin, id: string, input: Partial<SaveScheduledTaskInput>) {
  const task = await client.update(id, input)
  const workflowHistoryTask = isWorkflowHistoryRetentionTask(task)
  auditTask(admin, 'update', task, {
    fields: Object.keys(input),
    ...(input.payload?.hosts && { hosts: input.payload.hosts }),
    ...(workflowHistoryTask &&
      input.payload?.retentionDays !== undefined && { retentionDays: task.payload?.retentionDays })
  })
  if (workflowHistoryTask) {
    revalidatePath(pagePath('/automations/workflows'))
    revalidatePath(pagePath('/admin/system/maintenance-tasks'))
  }
  return task
}

export const updateScheduledTaskAction = serverAction({
  access: () => requireActingAdmin(),
  input: updateTaskInput,
  failure: 'Could not update the maintenance task.',
  run: async ({ id, input }, admin) => {
    // A payload sent without its action still has to suit the stored action.
    if (input.actionType === undefined && input.payload !== undefined) {
      const { actionType } = await client.get(id)
      parseActionInput(updateTaskInput, { id, input: { ...input, actionType } })
    }
    return updateTask(admin, id, input)
  }
})

export const setScheduledTasksEnabledAction = async (taskIds: string[], enabled: boolean) =>
  runBulk(taskIds, id => updateScheduledTaskAction({ id, input: { enabled } }))

export const saveWorkflowHistoryRetentionAction = serverAction({
  access: async () => {
    const admin = await getCurrentUser()
    if (admin.isPlatformAdmin) return admin
    throw new PublicActionError('Only platform administrators can change workflow history retention.', {
      code: 'forbidden',
      status: 403
    })
  },
  input: retentionDays,
  invalid: { message: retentionMessage },
  failure: 'Could not save workflow history retention.',
  run: async (days, admin) => {
    const task = await getWorkflowHistoryRetentionTask()
    return toWorkflowHistoryRetention(await updateTask(admin, task.id, { payload: { retentionDays: days } }))
  }
})

export const runScheduledTaskNowAction = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not run the maintenance task.',
  run: async (id, admin) => auditTask(admin, 'run', await client.runNow(id, admin.id))
})

export const deleteScheduledTaskAction = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not delete the maintenance task.',
  run: async (id, admin) => auditTask(admin, 'delete', await client.remove(id))
})

export const deleteScheduledTasksAction = async (taskIds: string[]) => runBulk(taskIds, deleteScheduledTaskAction)
