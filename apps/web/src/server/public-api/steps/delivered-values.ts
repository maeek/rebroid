import { fieldText } from '@rebroid/core/automation/command-registry'
import { visitAutomationSteps, type AutomationDefinitionStep } from '@rebroid/core/automation/definition'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { textPlaceholders } from '@rebroid/core/automation/text-template'
import 'server-only'
import { managementSteps } from './management-steps'

/** What a step makes its outputs of. What a change answers with is the work of the run, and no text from outside. */
const sourceOf = (step: AutomationDefinitionStep): unknown => {
  if ('uses' in step)
    return isManagementStep(step.uses) && !managementSteps.get(step.uses)?.facts.reads ? [] : step.with
  if (step.type === 'repeat') return step.forEach
  return step.type === 'machines' ? step.on : []
}

/** Tells which values the sender of a webhook decides: the inputs that a delivery fills in, and what steps read by them. */
export const deliveredValues = (steps: readonly AutomationDefinitionStep[], inputs: readonly string[]) => {
  const madeOfThem = new Set<unknown>()
  const isDelivered = (value: unknown): boolean => {
    if (typeof value !== 'object' || value === null) return false
    const text = fieldText(value)
    if (typeof text === 'string') return textPlaceholders(text).some(({ ref }) => isDelivered(ref))
    if ('$input' in value) return inputs.some(key => key === value.$input)
    if ('source' in value && value.source === 'input') return 'key' in value && inputs.some(key => key === value.key)
    if ('source' in value && value.source === 'stepOutput') return 'stepId' in value && madeOfThem.has(value.stepId)
    return Object.values(value).some(isDelivered)
  }
  visitAutomationSteps(steps, step => {
    if (isDelivered(sourceOf(step))) madeOfThem.add(step.id)
  })
  return isDelivered
}
