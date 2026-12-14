'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, actionInt, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { cronExpressionSchema, displayNameSchema } from '@/shared/contracts/input-schemas'
import {
  isWorkflowHistoryRetentionTask,
  type SaveScheduledTaskInput,
  type ScheduledTask
} from '@/shared/contracts/scheduled-task'
import { orchestratorScheduledTasksClient } from './client'
import { getWorkflowHistoryRetentionTask, toWorkflowHistoryRetention } from './workflow-history-retention'

type Admin = Awaited<ReturnType<typeof requireAdmin>>

const retentionDaysInput = actionInt({ min: 1, max: 3650 })
const retentionMessage = 'Enter a whole number between 1 and 3,650 days.'
const retentionInput = z.object({ retentionDays: retentionDaysInput })
const taskTarget = z.object({ id: actionId })
const createTaskInput = z.strictObject({
  name: displayNameSchema,
  enabled: z.boolean().optional(),
  cronExpression: cronExpressionSchema,
  actionType: z.enum([
    'clean_orphaned_apk_files',
    'prune_images',
    'prune_containers',
    'prune_networks',
    'prune_volumes',
    'prune_all',
    'clean_runtime_logs',
    'clean_workflow_history',
    'clean_interrupted_image_builds',
    'clean_image_build_history',
    'measure_volume_sizes'
  ]),
  payload: z
    .strictObject({ danglingOnly: z.boolean().optional(), retentionDays: retentionDaysInput.optional() })
    .nullable()
    .optional()
}) satisfies z.ZodType<SaveScheduledTaskInput>
const updateTaskInput = taskTarget.extend({ input: createTaskInput.partial() })

const adminTaskAction = (fallbackMessage: string, perform: (admin: Admin) => Promise<ScheduledTask>) =>
  runSafeAction(async () => perform(await requireAdmin()), { fallbackMessage, logLabel: fallbackMessage })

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

export const createScheduledTaskAction = async (request: SaveScheduledTaskInput) =>
  adminTaskAction('Could not create the maintenance task.', async admin => {
    const input = parseActionInput(createTaskInput, request)
    const task = await orchestratorScheduledTasksClient.create(input)
    return auditTask(admin, 'create', task, { cronExpression: task.cronExpression })
  })

async function updateTask(admin: Admin, id: string, input: Partial<SaveScheduledTaskInput>) {
  const task = await orchestratorScheduledTasksClient.update(id, input)
  const workflowHistoryTask = isWorkflowHistoryRetentionTask(task)
  auditTask(admin, 'update', task, {
    fields: Object.keys(input),
    ...(workflowHistoryTask &&
      input.payload?.retentionDays !== undefined && { retentionDays: task.payload?.retentionDays })
  })
  if (workflowHistoryTask) {
    revalidatePath('/automations')
    revalidatePath('/platform/scheduler')
  }
  return task
}

export const updateScheduledTaskAction = async (taskId: string, request: Partial<SaveScheduledTaskInput>) =>
  adminTaskAction('Could not update the maintenance task.', admin => {
    const { id, input } = parseActionInput(updateTaskInput, { id: taskId, input: request })
    return updateTask(admin, id, input)
  })

export const saveWorkflowHistoryRetentionAction = async (days: number) =>
  runSafeAction(
    async () => {
      const admin = await getCurrentUser()
      if (!admin.isPlatformAdmin) {
        throw new PublicActionError('Only platform administrators can change workflow history retention.', {
          code: 'forbidden',
          status: 403
        })
      }
      const { retentionDays } = parseActionInput(
        retentionInput,
        { retentionDays: days },
        { message: retentionMessage, fieldMessages: { retentionDays: retentionMessage } }
      )
      const task = await getWorkflowHistoryRetentionTask()
      const saved = await updateTask(admin, task.id, { payload: { retentionDays } })
      return toWorkflowHistoryRetention(saved)
    },
    { fallbackMessage: 'Could not save workflow history retention.', logLabel: 'Save workflow history retention' }
  )

export const runScheduledTaskNowAction = async (taskId: string) =>
  adminTaskAction('Could not run the maintenance task.', async admin => {
    const { id } = parseActionInput(taskTarget, { id: taskId })
    return auditTask(admin, 'run', await orchestratorScheduledTasksClient.runNow(id))
  })

export const deleteScheduledTaskAction = async (taskId: string) =>
  adminTaskAction('Could not delete the maintenance task.', async admin => {
    const { id } = parseActionInput(taskTarget, { id: taskId })
    return auditTask(admin, 'delete', await orchestratorScheduledTasksClient.remove(id))
  })
