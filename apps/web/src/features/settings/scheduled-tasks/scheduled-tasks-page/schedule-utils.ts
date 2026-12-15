import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { cronToSchedule, defaultSchedule } from '@/shared/model/automation-schedule'
import type { FormState } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/types'
import type { ScheduledTask, ScheduledTaskActionType } from '@/shared/contracts/scheduled-task'

export const actionNeedsDanglingOnly = (type: ScheduledTaskActionType) => type === 'prune_images'

export const actionKeepsHistory = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' || type === 'clean_image_build_history'

export const defaultRetentionDaysFor = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' ? defaultWorkflowHistoryRetentionDays : 30

const retentionActionTypes = ['clean_runtime_logs', 'clean_workflow_history', 'clean_image_build_history'] as const
export type RetentionActionType = (typeof retentionActionTypes)[number]

/** The action, when it removes data older than a number of days. */
export const retentionActionFor = (type: ScheduledTaskActionType): RetentionActionType | undefined =>
  retentionActionTypes.find(retentionType => retentionType === type)

export const defaultForm = (actionType: ScheduledTaskActionType): FormState => ({
  name: '',
  enabled: true,
  actionType,
  payload: {},
  schedule: defaultSchedule
})

export const taskToForm = (task: ScheduledTask): FormState => ({
  id: task.id,
  name: task.name,
  enabled: task.enabled,
  kind: task.kind,
  predefinedKey: task.predefinedKey,
  actionType: task.actionType,
  payload: task.payload ?? {},
  schedule: cronToSchedule(task.cronExpression)
})

export const normalizePayload = (form: FormState) => {
  if (actionNeedsDanglingOnly(form.actionType)) {
    return { danglingOnly: form.payload?.danglingOnly ?? true }
  }

  if (retentionActionFor(form.actionType)) {
    return { retentionDays: Number(form.payload?.retentionDays ?? defaultRetentionDaysFor(form.actionType)) }
  }

  return null
}

const dockerCleanupActions = new Set<ScheduledTaskActionType>([
  'prune_images',
  'prune_containers',
  'prune_networks',
  'prune_volumes',
  'prune_all'
])
const scheduledTaskGroups = ['docker', 'retention', 'integrity', 'custom'] as const
export type ScheduledTaskGroup = (typeof scheduledTaskGroups)[number]

/** Built-in tasks group by what they clean; custom tasks are listed together last. */
export const scheduledTaskGroup = (task: ScheduledTask): ScheduledTaskGroup => {
  if (task.kind === 'custom') return 'custom'
  if (dockerCleanupActions.has(task.actionType)) return 'docker'
  if (retentionActionFor(task.actionType)) return 'retention'
  return 'integrity'
}

/** Stable-sorts tasks into their groups while keeping the chosen order inside each group. */
export const groupScheduledTasks = (tasks: readonly ScheduledTask[]) =>
  tasks.toSorted(
    (left, right) =>
      scheduledTaskGroups.indexOf(scheduledTaskGroup(left)) - scheduledTaskGroups.indexOf(scheduledTaskGroup(right))
  )

const destructiveRunActions = ['prune_containers', 'prune_volumes', 'prune_all'] as const
export type DestructiveRunAction = (typeof destructiveRunActions)[number]

/** Running these now deletes data across the Docker host, so a manual run asks first. */
export const destructiveRunActionFor = (task: ScheduledTask): DestructiveRunAction | undefined =>
  destructiveRunActions.find(type => type === task.actionType)
