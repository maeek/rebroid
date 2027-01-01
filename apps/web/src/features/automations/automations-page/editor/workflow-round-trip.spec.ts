import { expect, it } from 'vitest'
import { parse } from 'yaml'
import { readAutomationStepFromText } from '../steps/shared/automation-step-clipboard'
import { buildYaml, definitionToForm } from './builder-utils'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

const log = (id: string) => ({ id, uses: 'debug.log', with: { message: id } })
const list = { source: 'stepOutput' as const, stepId: 'create', outputKey: 'machine' }

/** Every kind of step, with a name, and some with a key that only a newer Rebroid knows. */
const steps = [
  {
    id: 'create',
    name: 'Create the machine',
    uses: 'rebroid.vm.createFromTemplate',
    with: { name: { $text: 'test-{run.date}' }, template: { $input: 'template' } },
    keep: true,
    timeoutMs: 60_000,
    onFailure: { steps: [log('failed')] },
    note: 'newer'
  },
  {
    id: 'check',
    name: 'Check',
    type: 'condition',
    condition: {
      groups: [{ conditions: [{ value: { source: 'runContext', key: 'run.date' }, operator: 'exists' }] }]
    },
    then: [log('then')],
    else: [log('else')],
    note: 'newer'
  },
  {
    id: 'pick',
    name: 'Pick',
    type: 'switch',
    value: { source: 'input', key: 'size' },
    cases: [{ value: 'small', steps: [log('small')] }],
    default: [log('other')],
    note: 'newer'
  },
  {
    id: 'each',
    name: 'Each',
    type: 'repeat',
    forEach: {
      items: list,
      where: [{ key: 'name', operator: 'contains', value: 'nightly' }],
      skip: 7,
      limit: 20
    },
    maxIterations: 100,
    steps: [log('entry')],
    note: 'newer'
  },
  {
    id: 'machines',
    name: 'On them',
    type: 'machines',
    machineType: 'android',
    on: [{ kind: 'device', id: 'one', label: 'Pixel' }],
    startIfNeeded: true,
    whenBusy: 'skip',
    onMachineFailure: 'ignore',
    steps: [log('inside'), { id: 'inner-end', type: 'always', steps: [log('inner')] }],
    note: 'newer'
  },
  { id: 'back', name: 'Again', type: 'ref', target: 'create', maxJumps: 2, note: 'newer' },
  { id: 'end', name: 'At the end', type: 'always', steps: [log('last')], note: 'newer' }
]

const definition = {
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Everything' },
  spec: {
    inputs: [
      { key: 'template', type: 'resource', kind: 'vm-template', required: true },
      { key: 'size', type: 'text', default: 'small' }
    ],
    steps
  }
} as unknown as AutomationDefinition

it('writes every kind of step back as it was read', () => {
  const written: unknown = parse(buildYaml(definitionToForm(definition)))
  expect(written).toMatchObject({ spec: { inputs: definition.spec.inputs } })
  expect((written as AutomationDefinition).spec.steps).toEqual(steps)
})

it('pastes every kind of step with all that it holds', () => {
  const form = definitionToForm(definition)
  const pasted = form.steps.map(step => {
    const text = JSON.stringify({ type: 'rebroid.workflow.step', version: 1, step })
    const copy = readAutomationStepFromText(text, [])
    if (!copy) throw new Error(`The clipboard refuses ${step.kind}.`)
    return copy
  })
  const written: unknown = parse(buildYaml({ ...form, steps: pasted }))
  // A copy has ids of its own, which its own steps follow.
  const ids = JSON.stringify((written as AutomationDefinition).spec.steps).replaceAll('-copy', '')
  expect(JSON.parse(ids)).toEqual(steps)
})
