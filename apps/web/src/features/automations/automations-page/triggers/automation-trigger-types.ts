import type { TriggerApplication } from './automation-trigger-resource-options'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationStartPolicy, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { ScheduleDraft } from '@/shared/model/automation-schedule'
import type { AutomationTag } from '@rebroid/core/automation/definition'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** A machine to schedule on. A device has its profiles in `app`. */
export type ScheduleMachine = WorkflowRunMachine & { app?: TriggerApplication }

export type TriggerFormState = {
  inputRevision?: number
  inputs?: Record<string, string>
  secretChanges?: Record<string, string | null>
  configuredSecrets?: string[]
  id?: string
  /** Saving it as a person lifts the mark of an assistant. */
  changedByAssistant?: true
  name: string
  description: string
  automationId: string
  /** Null before one is chosen, and for a workflow that runs without a machine. */
  target: WorkflowTargetRef | null
  external?: boolean
  profileMode: ApplicationProfileMode
  profileName: string
  enabled: boolean
  tags: AutomationTag[]
  schedule: ScheduleDraft
  startPolicy: AutomationStartPolicy
}
