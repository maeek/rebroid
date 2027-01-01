import type { AutomationCommandOutput, AutomationValueRef } from '@rebroid/core/automation/definition'

export interface AutomationStepReferenceOption {
  id: string
  label: string
  uses?: string
  outputs: AutomationCommandOutput[]
}

/** A value that a condition can look at. Text written in the condition itself is not one of these. */
export interface AutomationReferenceOption {
  id: string
  label: string
  description?: string
  group: 'inputs' | 'previousSteps' | 'runContext'
  value: Exclude<AutomationValueRef, { source: 'literal' }>
}

export type LiteralKind = 'string' | 'number' | 'boolean' | 'null'
