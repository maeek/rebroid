import { describe, expect, it } from 'vitest'
import { buildDefinition, buildYaml, defaultForm, defaultStep, definitionToForm } from './builder-utils'
import type { AutomationDefinition, WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

const text: WorkflowInputDeclaration = { key: 'machine', type: 'text' }

describe('the machine of a workflow in the visual editor', () => {
  it('follows from the steps of a new workflow', () => {
    const form = defaultForm()
    const inputsOf = (patch: Partial<typeof form>) => buildDefinition({ ...form, ...patch }).spec.inputs
    expect(inputsOf({})).toEqual([{ key: 'machine', type: 'android', required: true }])
    expect(inputsOf({ steps: [defaultStep('flow.wait')] })).toMatchObject([{ type: 'android' }])
    expect(
      inputsOf({
        steps: [{ ...defaultStep('flow.wait'), outcomes: { onFailure: { steps: [defaultStep('machine.forceOff')] } } }]
      })
    ).toMatchObject([{ type: 'virtual-machine' }])
    expect(inputsOf({ inputs: [text] })).toEqual([{ key: 'machine_2', type: 'android', required: true }, text])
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
