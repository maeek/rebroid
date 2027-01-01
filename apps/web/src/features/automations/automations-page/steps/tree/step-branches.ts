import { AUTOMATION_STEP_OUTCOMES } from '@rebroid/core/automation/definition'
import type { AutomationActionStepForm, AutomationStepForm, AutomationStepOutcomeForm } from '../../editor/step-form'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

export const isOutcomeBranch = (
  outcome: AutomationStepOutcomeForm | undefined
): outcome is { steps: AutomationStepForm[] } => typeof outcome === 'object' && outcome !== null

/** The outcomes an action has set, in their fixed order. */
export const actionOutcomeEntries = (step: AutomationActionStepForm) =>
  AUTOMATION_STEP_OUTCOMES.flatMap(key => {
    const outcome = step.outcomes?.[key]
    return outcome === undefined ? [] : [{ key, outcome }]
  })

/** The list ID of an action's outcome branch. */
export const outcomeListId = (clientKey: string, key: AutomationStepOutcomeKey) => `${clientKey}:${key}`

/**
 * Replaces the lists directly inside a step, in workflow order. This is the one place that knows which lists a kind
 * of step holds and what their IDs are. A step that holds none is returned as it is.
 */
export const mapStepBranches = (
  step: AutomationStepForm,
  map: (steps: AutomationStepForm[], listId: string) => AutomationStepForm[]
): AutomationStepForm => {
  const { clientKey } = step
  if (step.kind === 'condition') {
    return {
      ...step,
      thenSteps: map(step.thenSteps, `${clientKey}:then`),
      elseSteps: map(step.elseSteps, `${clientKey}:else`)
    }
  }
  if (step.kind === 'switch') {
    return {
      ...step,
      cases: step.cases.map(item => ({ ...item, steps: map(item.steps, `${clientKey}:case:${item.clientKey}`) })),
      defaultSteps: map(step.defaultSteps, `${clientKey}:default`)
    }
  }
  if (step.kind === 'repeat' || step.kind === 'machines' || step.kind === 'always')
    return { ...step, steps: map(step.steps, `${clientKey}:steps`) }
  if (step.kind === 'action' && step.outcomes) {
    const outcomes = Object.fromEntries(
      actionOutcomeEntries(step).map(({ key, outcome }): [AutomationStepOutcomeKey, AutomationStepOutcomeForm] => [
        key,
        isOutcomeBranch(outcome) ? { steps: map(outcome.steps, outcomeListId(clientKey, key)) } : outcome
      ])
    )
    return { ...step, outcomes }
  }
  return step
}

/** The lists directly inside a step, in workflow order. */
export const nestedListsForStep = (step: AutomationStepForm) => {
  const lists: Array<{ id: string; steps: AutomationStepForm[] }> = []
  mapStepBranches(step, (steps, id) => {
    lists.push({ id, steps })
    return steps
  })
  return lists
}
