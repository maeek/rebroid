import type { ScheduledTask } from '@rebroid/core/contracts/scheduled-tasks'

export type {
  CreateScheduledTask as SaveScheduledTaskInput,
  SchedulePreview,
  ScheduledTask,
  ScheduledTaskAction
} from '@rebroid/core/contracts/scheduled-tasks'
export type ScheduledTaskActionType = ScheduledTask['actionType']

export const workflowHistoryRetentionKey = 'clean-workflow-history'
export const defaultWorkflowHistoryRetentionDays = 7

export interface WorkflowHistoryRetention {
  retentionDays: number
  enabled: boolean
}

export const isWorkflowHistoryRetentionTask = (task: ScheduledTask) =>
  task.kind === 'predefined' &&
  task.predefinedKey === workflowHistoryRetentionKey &&
  task.actionType === 'clean_workflow_history'
