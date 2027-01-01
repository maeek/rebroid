import { visitAutomationSteps } from '@rebroid/core/automation/definition'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { managementAction } from '@rebroid/core/automation/management/find-action'
import { backupLabelField } from '@rebroid/core/contracts/backup-files'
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

// They run every night with nobody watching, so what a person made by hand has to stay.
it('backs up every night and deletes only the backups it made itself', () => {
  const { definition } = workflowStarter('backup', { title: name => name, step: key => key })
  const create = definition.spec.steps.find(step => step.id === 'backup')
  const old = definition.spec.steps.find(step => step.id === 'old-backups')
  const label = create && 'uses' in create ? create.with.label : undefined
  expect(backupLabelField.safeParse(label).success).toBe(true)
  expect(old).toMatchObject({ forEach: { where: [{ key: 'label', operator: 'equals', value: label }], skip: 7 } })
  const files = managementAction('rebroid.backup.list')?.outputs.find(({ key }) => key === 'files')
  const fields = Array.isArray(files?.item) ? files.item.map(({ key }) => key) : []
  expect(fields).toContain('label')
})
