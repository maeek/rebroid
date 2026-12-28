import { describe, expect, it } from 'vitest'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import {
  buildDefinition,
  buildYaml,
  defaultConditionStep,
  defaultForm,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep,
  definitionToForm,
  firstWorkflowAction
} from './builder-utils'
import type { AutomationStepForm } from './step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition, WorkflowInputDeclaration } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const text: WorkflowInputDeclaration = { key: 'machine', type: 'text' }

describe('the machine of a workflow in the visual editor', () => {
  it('is the chosen one in a new workflow, with a first step that works there', () => {
    const commands = [
      { uses: 'debug.log', needs: [] },
      { uses: 'android.viewerCommand', needs: ['android'] },
      { uses: 'machine.start', needs: ['start'] }
    ] as unknown as AutomationCommand[]
    const first = (type: WorkflowMachineType, available = commands) => firstWorkflowAction(available, type)?.uses
    expect(first('android')).toBe('android.viewerCommand')
    expect(first('virtual-machine')).toBe('machine.start')
    expect(first('virtual-machine', commands.slice(0, 2))).toBe('debug.log')
    expect(first('virtual-machine', commands.slice(1, 2))).toBeUndefined()
    const { spec } = buildDefinition(defaultForm('machine.start', 'Start', 'virtual-machine'))
    expect(spec.inputs).toEqual([{ key: 'machine', type: 'virtual-machine', required: true }])
  })

  it('stays as declared, and in front of the values', () => {
    const machine: WorkflowInputDeclaration = { key: 'host', type: 'virtual-machine', required: true }
    const { spec } = buildDefinition({ ...defaultForm('flow.wait'), inputs: [text, machine] })
    expect(spec.inputs).toEqual([machine, text])
  })

  it('survives opening a workflow without a change to its text', () => {
    const definition: AutomationDefinition = {
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Till' },
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
        steps: [{ id: 'pause', uses: 'flow.wait', with: { durationMs: 1000 } }]
      }
    }
    const form = definitionToForm(definition, 'till')
    expect(buildDefinition(form)).toEqual(definition)
    expect(buildYaml(definitionToForm(buildDefinition(form), 'till'))).toBe(buildYaml(form))
  })
})

it('keeps the keys of the steps in every kind of block when the YAML is read again', () => {
  const inside = (id: string) => [{ ...defaultStep('debug.log', 1, `key-${id}`), id }]
  const steps: AutomationStepForm[] = [
    { ...defaultConditionStep(1, 'key-condition'), thenSteps: inside('then'), elseSteps: inside('else') },
    {
      ...defaultSwitchStep(1, 'key-switch'),
      cases: [{ clientKey: 'case', value: 'a', steps: inside('case') }],
      defaultSteps: inside('default')
    },
    { ...defaultRepeatStep(1, 'key-repeat'), steps: inside('repeated') },
    { ...defaultStep('debug.log', 4, 'key-action'), outcomes: { onFailure: { steps: inside('failed') } } }
  ]
  const keys = (list: AutomationStepForm[]) => {
    const found: string[] = []
    visitStepScopes(list, step => void found.push(step.clientKey))
    return found
  }
  const read = definitionToForm(buildDefinition({ ...defaultForm(), steps }), null, steps)
  expect(keys(steps)).toHaveLength(10)
  expect(keys(read.steps)).toEqual(keys(steps))
})
