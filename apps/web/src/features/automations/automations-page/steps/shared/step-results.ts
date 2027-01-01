import type { ValueSource } from './step-values'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommandOutput, AutomationValueRef } from '@rebroid/core/automation/definition'

/** What an earlier step gives, with what the step is called. */
export type StepResult = { value: AutomationValueRef; step: string; output: AutomationCommandOutput }

/** The results that a step can read, the nearest step first. */
export const resultsOf = (
  values: ReadonlyMap<string, ValueSource> | undefined,
  titleOf: (step: AutomationStepForm) => string,
  matches: (output: AutomationCommandOutput) => boolean
): StepResult[] =>
  [...(values ?? [])].toReversed().flatMap(([stepId, { step, outputs }]) =>
    (outputs ?? []).filter(matches).map(output => ({
      value: { source: 'stepOutput' as const, stepId, outputKey: output.key },
      step: titleOf(step),
      output
    }))
  )
