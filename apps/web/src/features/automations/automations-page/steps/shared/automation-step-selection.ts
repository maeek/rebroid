import { nestedListsForStep } from '../tree/automation-step-tree'
import type { AutomationStepForm } from '../../editor/builder-utils'

/** The client keys of every step in the tree, in document order. */
export const collectStepKeys = (steps: AutomationStepForm[]) => {
  const stepKeys: string[] = []
  const visit = (items: AutomationStepForm[]) => {
    for (const step of items) {
      stepKeys.push(step.clientKey)
      for (const branch of nestedListsForStep(step)) visit(branch.steps)
    }
  }
  visit(steps)
  return stepKeys
}

/** Selects the workflow's Start node, whose inspector holds how the workflow starts and its inputs. */
export const WORKFLOW_START_KEY = 'canvas:start'

export const firstStepKey = (steps: AutomationStepForm[]) => steps[0]?.clientKey ?? null

export const selectionAfterDelete = (steps: AutomationStepForm[], deletedIndex: number) =>
  steps[deletedIndex + 1]?.clientKey ?? steps[deletedIndex - 1]?.clientKey ?? null
