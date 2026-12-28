import { defaultConditionStep } from '../../editor/builder-utils'
import { withUniqueStepId } from '../shared/automation-step-create'
import type {
  AutomationActionStepForm,
  AutomationStepOutcomeForm,
  AutomationConditionStepForm,
  AutomationStepForm,
  AutomationSwitchStepForm
} from '../../editor/step-form'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

const clientKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

/** A blank value of the same kind as the switch's last case, so the new case starts out comparable. */
const blankCaseValue = (step: AutomationSwitchStepForm) => {
  const sample = step.cases.at(-1)?.value
  if (typeof sample === 'number') return 0
  if (typeof sample === 'boolean') return !sample
  return ''
}

/** Adds an empty case after the switch's other cases. */
export const withNewSwitchCase = (step: AutomationSwitchStepForm): AutomationSwitchStepForm => ({
  ...step,
  cases: [...step.cases, { clientKey: clientKey(), value: blankCaseValue(step), steps: [] }]
})

/**
 * Adds an "else if" to a condition: a new condition in its Otherwise branch, whose own Otherwise keeps the steps that
 * ran there before. Returns the changed condition and the new one, which needs its check set.
 */
export const withElseIf = (
  step: AutomationConditionStepForm,
  rootSteps: AutomationStepForm[]
): { step: AutomationConditionStepForm; added: AutomationConditionStepForm } => {
  const added = withUniqueStepId(
    { ...defaultConditionStep(2), thenSteps: [], elseSteps: step.elseSteps },
    rootSteps
  ) as AutomationConditionStepForm
  return { step: { ...step, elseSteps: [added] }, added }
}

/** The action with one outcome changed; a branch keeps its steps when it is chosen again. */
export const withOutcome = (
  step: AutomationActionStepForm,
  key: AutomationStepOutcomeKey,
  outcome: AutomationStepOutcomeForm | undefined
): AutomationActionStepForm => {
  const { [key]: previous, ...rest } = step.outcomes ?? {}
  const next = typeof outcome === 'object' && typeof previous === 'object' ? previous : outcome
  const outcomes = next === undefined ? rest : { ...rest, [key]: next }
  const base = { ...step }
  delete base.outcomes
  return Object.keys(outcomes).length ? { ...base, outcomes } : base
}
