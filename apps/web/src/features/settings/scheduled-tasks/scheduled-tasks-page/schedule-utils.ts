import { featurePresentations } from '@/shared/capabilities'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { cronToSchedule, defaultSchedule } from '@/shared/model/automation-schedule'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import type { FormState } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/types'
import type { ScheduledTask, ScheduledTaskAction, ScheduledTaskActionType } from '@/shared/contracts/scheduled-task'

/** What counts as unused for these is chosen on the clean-up page, once for all of them. */
export const actionFollowsCleanUpSettings = (type: ScheduledTaskActionType) => type.startsWith('prune_')

export const actionKeepsHistory = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' || type === 'clean_image_build_history'

export const defaultRetentionDaysFor = (type: ScheduledTaskActionType) =>
  type === 'clean_workflow_history' ? defaultWorkflowHistoryRetentionDays : 30

const retentionActionTypes = ['clean_runtime_logs', 'clean_workflow_history', 'clean_image_build_history'] as const
export type RetentionActionType = (typeof retentionActionTypes)[number]

/** The action, when it removes data older than a number of days. */
export const retentionActionFor = (type: ScheduledTaskActionType): RetentionActionType | undefined =>
  retentionActionTypes.find(retentionType => retentionType === type)

/** The two power actions of a virtual machine, which store the machine they act on. */
export const actionNeedsMachine = (type: ScheduledTaskActionType) =>
  type === 'start_virtual_machine' || type === 'shut_down_virtual_machine'

export type MachineRef = { hostId: string; uuid: string }

/** The machine a payload names, or undefined while none is picked. */
export const machineRefOf = (payload: ScheduledTask['payload'] | undefined): MachineRef | undefined =>
  payload?.hostId && payload.uuid ? { hostId: payload.hostId, uuid: payload.uuid } : undefined

/** The agents that a Docker task works on: every one that is connected, or these. */
export type TaskHosts = 'all' | string[]

/** What a payload says, or else where the action starts. */
export const taskHostsOf = (
  payload: ScheduledTask['payload'] | undefined,
  action: Pick<ScheduledTaskAction, 'defaultHosts'>
): TaskHosts => payload?.hosts ?? (action.defaultHosts === 'all' ? 'all' : [localDockerHostId])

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
  if (actionNeedsMachine(form.actionType)) return machineRefOf(form.payload) ?? null

  if (retentionActionFor(form.actionType)) {
    return { retentionDays: Number(form.payload?.retentionDays ?? defaultRetentionDaysFor(form.actionType)) }
  }

  return form.payload?.hosts ? { hosts: form.payload.hosts } : null
}

type TaskCapability = NonNullable<ScheduledTaskAction['capability']>

/** An action of Rebroid itself has none, nor has one that this release no longer knows. They come last. */
const capabilityOrder = (capability: TaskCapability | undefined) =>
  capability ? featurePresentations[capability].order : Number.MAX_SAFE_INTEGER

/** Stable-sorts by feature, in the order the Features page lists them, and keeps the chosen order inside each one. */
export const groupByCapability = <Item>(
  items: readonly Item[],
  capabilityOf: (item: Item) => TaskCapability | undefined
) => items.toSorted((left, right) => capabilityOrder(capabilityOf(left)) - capabilityOrder(capabilityOf(right)))

const destructiveRunActions = ['prune_containers', 'prune_images', 'prune_volumes', 'prune_all'] as const
export type DestructiveRunAction = (typeof destructiveRunActions)[number]

/** Running these now deletes data across the Docker host, so a manual run asks first. */
export const destructiveRunActionFor = (task: ScheduledTask): DestructiveRunAction | undefined =>
  destructiveRunActions.find(type => type === task.actionType)
