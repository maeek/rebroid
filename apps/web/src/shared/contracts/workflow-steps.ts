import type { AutomationCommand, AutomationValidation } from './automation'
import type { ManagementAction } from '@rebroid/core/automation/management/action'

/** Why a step is there but cannot be used. `detail` is a permission, a feature or a rule for assistants, if it is one. */
export type StepUnavailable = { reason: 'permission' | 'administrator' | 'feature' | 'limit'; detail: string }

/** A step that the workflow editor offers: on a machine, or one that manages something in Rebroid. */
export type WorkflowCommand = AutomationCommand & {
  /** What the editor knows about the fields and the outputs of a management step. */
  management?: ManagementAction
  unavailable?: StepUnavailable
}

/** What keeps a workflow from being saved or started, at the step and the field that it is about. */
export type WorkflowStepProblem = { stepId: string | null; field: string | null; message: string }

/** A checked workflow. It is valid only without problems. */
export type CheckedWorkflowYaml = AutomationValidation & { problems: WorkflowStepProblem[] }
