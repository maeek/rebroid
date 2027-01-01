import type { AutomationCommand, AutomationValidation } from './automation'
import type { ManagementAction } from '@rebroid/core/automation/management/action'

/** Why a step is there but cannot be used. `detail` is a permission, a feature or a rule for assistants, if it is one. */
export type StepUnavailable = { reason: 'permission' | 'administrator' | 'feature' | 'limit'; detail: string }

/** A step that the workflow editor offers: on a machine, or one that manages something in Rebroid. */
export type WorkflowCommand = AutomationCommand & {
  /** What the editor knows about the fields and the outputs of a management step. */
  management?: ManagementAction
  /** It cannot be tried on its own. */
  onlyInRun?: true
  unavailable?: StepUnavailable
}

/** What keeps a workflow from being saved or started, at the step and the field that it is about. */
export type WorkflowStepProblem = { stepId: string | null; field: string | null; message: string }

/** A checked workflow. It is valid only without problems. */
export type CheckedWorkflowYaml = AutomationValidation & { problems: WorkflowStepProblem[] }

/** What keeps a workflow from running on a schedule or through a webhook. Empty when nothing does. */
export type PlannedWorkflowCheck = {
  problems: {
    /** The name of the step, or its ID without one. Null for the workflow as a whole. */
    step: string | null
    message: string
  }[]
}
