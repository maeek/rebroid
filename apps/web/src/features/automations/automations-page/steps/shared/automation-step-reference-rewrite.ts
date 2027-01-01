import { mapAutomationSteps } from '../tree/automation-step-tree'
import { parseStepInput } from './automation-step-utils'
import { renameInValue } from './step-bindings'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationConditionExpression, AutomationValueRef } from '@rebroid/core/automation/definition'

export const rewriteAutomationStepReferences = (
  steps: AutomationStepForm[],
  ids: ReadonlyMap<string, string>
): AutomationStepForm[] => {
  if (!ids.size) return steps
  const rewriteValue = <T extends AutomationValueRef>(value: T): T => {
    const stepId = value.source === 'stepOutput' ? ids.get(value.stepId) : undefined
    return stepId ? { ...value, stepId } : value
  }
  const rewriteExpression = (expression: AutomationConditionExpression): AutomationConditionExpression => ({
    groups: expression.groups.map(group => ({
      conditions: group.conditions.map(rule => ({
        ...rule,
        value: rewriteValue(rule.value),
        ...(rule.compare ? { compare: rewriteValue(rule.compare) } : {})
      }))
    }))
  })

  return mapAutomationSteps(steps, step => {
    switch (step.kind) {
      case 'condition':
        return { ...step, condition: rewriteExpression(step.condition) }
      case 'switch':
        return { ...step, value: rewriteValue(step.value) }
      case 'repeat': {
        const { forEach } = step
        return {
          ...step,
          while: rewriteExpression(step.while),
          ...(forEach &&
            !Array.isArray(forEach.items) && { forEach: { ...forEach, items: rewriteValue(forEach.items) } })
        }
      }
      case 'machines':
        return Array.isArray(step.on) ? step : { ...step, on: rewriteValue(step.on) }
      case 'ref':
        return { ...step, target: ids.get(step.target) ?? step.target }
      case 'always':
        return step
      case 'action': {
        const input = parseStepInput(step)
        const next = renameInValue(input, ids)
        return next === input ? step : { ...step, withJson: JSON.stringify(next, null, 2) }
      }
    }
  })
}
