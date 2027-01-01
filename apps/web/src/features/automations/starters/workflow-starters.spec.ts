import { visitAutomationSteps } from '@rebroid/core/automation/definition'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { managementAction } from '@rebroid/core/automation/management/find-action'
import { expect, it } from 'vitest'
import { starterIds, workflowStarter } from './workflow-starters'

/** What a step takes from others, as `step.output`. */
const takenBy = (value: unknown): { stepId: string; outputKey: string }[] => {
  if (Array.isArray(value)) return value.flatMap(takenBy)
  if (typeof value !== 'object' || value === null) return []
  if ('stepId' in value && 'outputKey' in value) return [value as { stepId: string; outputKey: string }]
  return Object.values(value).flatMap(takenBy)
}

// The steps are made from the operations of Rebroid, and a starter would only fail once somebody uses it.
it.each([...starterIds])('%s names only fields and results that its steps have', id => {
  const { definition, questions } = workflowStarter(id, { title: name => name, step: key => key })
  const outputs = new Map<string, readonly string[]>()
  const unknown: string[] = []
  visitAutomationSteps(definition.spec.steps, step => {
    const action = 'uses' in step && isManagementStep(step.uses) ? managementAction(step.uses) : undefined
    if ('uses' in step && isManagementStep(step.uses)) {
      if (!action) unknown.push(step.uses)
      for (const field of Object.keys(step.with)) if (!action?.fields[field]) unknown.push(`${step.id}.${field}`)
      for (const { field } of questions.filter(({ stepId }) => stepId === step.id))
        if (!action?.fields[field]) unknown.push(`${step.id}.${field}`)
      outputs.set(step.id, action?.outputs.map(({ key }) => key) ?? [])
    }
    const taken = 'uses' in step ? takenBy(step.with) : takenBy({ ...step, steps: undefined })
    for (const { stepId, outputKey } of taken) {
      const known = outputs.get(stepId)
      if (known && !known.includes(outputKey)) unknown.push(`${stepId}.${outputKey}`)
    }
  })
  expect(unknown).toEqual([])
})
