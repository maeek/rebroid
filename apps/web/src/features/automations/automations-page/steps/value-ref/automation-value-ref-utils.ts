import { operatorLabels, operatorsForType, runContextOutput, unaryOperators } from '@rebroid/core/automation/metadata'
import type { AutomationStepReferenceOption, LiteralKind } from './automation-value-ref-constants'
import type {
  AutomationConditionOperator,
  AutomationCommandOutputMetadata,
  AutomationValueRef,
  AutomationValueType
} from '@rebroid/core/automation/definition'

export const referenceOptionId = (value: AutomationValueRef) => {
  if (value.source === 'literal') return 'literal'
  if (value.source === 'stepOutput') return `step:${value.stepId}:${value.outputKey}`
  return `${value.source}:${value.key}`
}

const outputForValueRef = (
  value: AutomationValueRef,
  stepOptions: AutomationStepReferenceOption[]
): AutomationCommandOutputMetadata | undefined => {
  if (value.source === 'runContext') return runContextOutput(value.key)
  if (value.source === 'stepOutput') {
    return stepOptions.find(step => step.id === value.stepId)?.outputs.find(output => output.key === value.outputKey)
  }
  return undefined
}

export const typeForValueRef = (
  value: AutomationValueRef,
  stepOptions: AutomationStepReferenceOption[]
): AutomationValueType => {
  if (value.source === 'literal') return literalType(value.value)
  // A condition compares the text of an input.
  if (value.source === 'input') return 'string'
  return outputForValueRef(value, stepOptions)?.type ?? 'unknown'
}

export const defaultOperatorForType = (type: AutomationValueType): AutomationConditionOperator =>
  operatorsForType(type)[0] ?? 'exists'

export const needsCompareValue = (operator: AutomationConditionOperator) => !unaryOperators.has(operator)

/** An operator's label, translated through `catalog.operator` with the shared English label as fallback. */
export const conditionOperatorLabel = (
  label: (kind: 'operator', id: string, fallback: string) => string,
  operator: AutomationConditionOperator
) => label('operator', operator, operatorLabels[operator])

export const literalKind = (value: unknown): LiteralKind => {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  return 'string'
}

const literalType = (value: unknown): AutomationValueType => {
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'string') return 'string'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  if (value && typeof value === 'object') return 'object'
  return 'unknown'
}

export const defaultLiteralValue = (kind: LiteralKind) => {
  if (kind === 'number') return 0
  if (kind === 'boolean') return true
  if (kind === 'null') return null
  return ''
}

export const defaultCompareValue = (type: AutomationValueType): AutomationValueRef => {
  if (type === 'number' || type === 'array') return { source: 'literal', value: 0 }
  if (type === 'boolean') return { source: 'literal', value: true }
  return { source: 'literal', value: '' }
}

export const valueRefLabel = (value: AutomationValueRef, stepOptions: AutomationStepReferenceOption[]) => {
  if (value.source === 'literal') return literalLabel(value.value)
  if (value.source === 'runContext') {
    return runContextOutput(value.key)?.label ?? value.key
  }
  if (value.source === 'input') return value.key
  const step = stepOptions.find(option => option.id === value.stepId)
  const output = step?.outputs.find(item => item.key === value.outputKey)
  return step && output ? `${step.label} > ${output.label}` : `${value.stepId} > ${value.outputKey}`
}

const literalLabel = (value: unknown) => {
  if (value === undefined || value === null || value === '') return 'empty'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return 'value'
  }
}
