import { z } from 'zod'
import type { AutomationConditionOperator, AutomationValueRef } from '@rebroid/core/automation/definition'

/**
 * A workflow step as the editor holds it. The types come from these schemas, which also check what the clipboard
 * brings: a field that is missing here is lost when a step is pasted. A half-finished step must pass, so they check
 * shapes, not whether the step could run.
 */

const valueRefSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('literal'), value: z.unknown().optional() }),
  z.object({ source: z.literal('runContext'), key: z.string() }),
  z.object({ source: z.literal('input'), key: z.string() }),
  z.object({ source: z.literal('stepOutput'), stepId: z.string(), outputKey: z.string() })
]) satisfies z.ZodType<AutomationValueRef>

const conditionExpressionSchema = z.object({
  groups: z.array(
    z.object({
      conditions: z.array(
        z.object({
          value: valueRefSchema,
          operator: z.custom<AutomationConditionOperator>(value => typeof value === 'string'),
          compare: valueRefSchema.optional()
        })
      )
    })
  )
})

/** Named, because TypeScript cannot infer a schema that contains itself. */
type StepList = z.ZodArray<typeof automationStepFormSchema>

const stepFields = { clientKey: z.string(), id: z.string() }

/** What happens after an action ends a certain way: a terminal action, or a branch of steps that then continues. */
const outcomeSchema = z.union([
  z.enum(['continue', 'stop', 'fail']),
  z.object({
    get steps(): StepList {
      return z.array(automationStepFormSchema)
    }
  })
])

const outcomesSchema = z.object({
  onSuccess: outcomeSchema.optional(),
  onFailure: outcomeSchema.optional(),
  onTimeout: outcomeSchema.optional()
})

const actionStepSchema = z.object({
  kind: z.literal('action'),
  ...stepFields,
  uses: z.string(),
  withJson: z.string(),
  uiState: z.record(z.string(), z.unknown()).optional().catch(undefined),
  /** Ends the step as timed out after this many milliseconds. */
  timeoutMs: z.number().optional().catch(undefined),
  outcomes: outcomesSchema.optional()
})

const conditionStepSchema = z.object({
  kind: z.literal('condition'),
  ...stepFields,
  condition: conditionExpressionSchema,
  get thenSteps(): StepList {
    return z.array(automationStepFormSchema)
  },
  get elseSteps(): StepList {
    return z.array(automationStepFormSchema)
  }
})

const switchCaseSchema = z.object({
  clientKey: z.string(),
  /** JSON leaves out a value that is not set yet. */
  value: z.unknown().default(undefined),
  get steps(): StepList {
    return z.array(automationStepFormSchema)
  }
})

const switchStepSchema = z.object({
  kind: z.literal('switch'),
  ...stepFields,
  value: valueRefSchema,
  cases: z.array(switchCaseSchema),
  get defaultSteps(): StepList {
    return z.array(automationStepFormSchema)
  }
})

const repeatStepSchema = z.object({
  kind: z.literal('repeat'),
  ...stepFields,
  mode: z.enum(['count', 'while']),
  count: z.number(),
  while: conditionExpressionSchema,
  maxIterations: z.number(),
  get steps(): StepList {
    return z.array(automationStepFormSchema)
  }
})

/** Jumps back to an earlier step. The canvas draws it as a loop connection. */
const refStepSchema = z.object({
  kind: z.literal('ref'),
  ...stepFields,
  target: z.string(),
  maxJumps: z.number()
})

export const automationStepFormSchema = z.discriminatedUnion('kind', [
  actionStepSchema,
  conditionStepSchema,
  switchStepSchema,
  repeatStepSchema,
  refStepSchema
])

export type AutomationStepForm = z.output<typeof automationStepFormSchema>
export type AutomationActionStepForm = z.output<typeof actionStepSchema>
export type AutomationConditionStepForm = z.output<typeof conditionStepSchema>
export type AutomationSwitchStepForm = z.output<typeof switchStepSchema>
export type AutomationSwitchCaseForm = z.output<typeof switchCaseSchema>
export type AutomationRepeatStepForm = z.output<typeof repeatStepSchema>
export type AutomationRefStepForm = z.output<typeof refStepSchema>
export type AutomationStepOutcomeForm = z.output<typeof outcomeSchema>
export type AutomationStepOutcomesForm = z.output<typeof outcomesSchema>
