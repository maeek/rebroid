import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { cronToSchedule, defaultSchedule } from '@/shared/model/automation-schedule'
import type { FormState } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/types'
import type { ScheduledTask, ScheduledTaskActionType } from '@/shared/contracts/scheduled-task'

export const actionNeedsDanglingOnly = (type: ScheduledTaskActionType) => type === 'prune_images'

export const actionKeepsHistory = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' || type === 'clean_image_build_history'

export const defaultRetentionDaysFor = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' ? defaultWorkflowHistoryRetentionDays : 30

const retentionLabels: Partial<Record<ScheduledTaskActionType, string>> = {
  clean_runtime_logs: 'Remove logs older than',
  clean_workflow_history: 'Keep finished workflow runs for',
  clean_image_build_history: 'Keep completed image builds for'
}

export const retentionLabelFor = (type: ScheduledTaskActionType) => retentionLabels[type]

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

  if (retentionLabelFor(form.actionType)) {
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
const retentionActions = new Set<ScheduledTaskActionType>([
  'clean_runtime_logs',
  'clean_workflow_history',
  'clean_image_build_history'
])

const scheduledTaskGroups = ['Docker cleanup', 'Data retention', 'Integrity', 'Custom tasks'] as const
export type ScheduledTaskGroup = (typeof scheduledTaskGroups)[number]

/** Built-in tasks group by what they clean; custom tasks are listed together last. */
export const scheduledTaskGroup = (task: ScheduledTask): ScheduledTaskGroup => {
  if (task.kind === 'custom') return 'Custom tasks'
  if (dockerCleanupActions.has(task.actionType)) return 'Docker cleanup'
  if (retentionActions.has(task.actionType)) return 'Data retention'
  return 'Integrity'
}

/** Stable-sorts tasks into their groups while keeping the chosen order inside each group. */
export const groupScheduledTasks = (tasks: readonly ScheduledTask[]) =>
  tasks.toSorted(
    (left, right) =>
      scheduledTaskGroups.indexOf(scheduledTaskGroup(left)) - scheduledTaskGroups.indexOf(scheduledTaskGroup(right))
  )

const destructiveRunActions = new Set<ScheduledTaskActionType>(['prune_containers', 'prune_volumes', 'prune_all'])

/** Running these now deletes data across the Docker host, so a manual run asks first. */
export const runNeedsConfirmation = (task: ScheduledTask) => destructiveRunActions.has(task.actionType)

export const runConfirmationDescription = (task: ScheduledTask) => {
  if (task.actionType === 'prune_volumes')
    return 'Permanently delete Docker volumes with no container references. They can still hold saved app data.'
  if (task.actionType === 'prune_containers')
    return 'Remove all stopped containers on the Docker host, including those outside Rebroid. This deletes their writable data.'
  return 'Remove stopped containers, dangling images, unused networks, and unused volumes across the Docker host, including outside Rebroid. Data in removed containers and volumes is lost. APK uploads are kept.'
}
