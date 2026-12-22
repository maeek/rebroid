import { describe, expect, it } from 'vitest'
import { buildAutomationYamlSchema } from './automation-yaml-schema'
import type { AutomationCommand } from '@/shared/contracts/automation'

const commands: AutomationCommand[] = [
  {
    uses: 'android.viewerCommand',
    label: 'Viewer command',
    description: 'Sends a supported viewer control command.',
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', enum: ['back', 'home', 'wake'] }
      },
      required: ['command'],
      additionalProperties: false
    },
    outputs: [{ key: 'summary', label: 'Summary', type: 'string', description: 'Step summary.' }],
    editor: {
      inputDefaults: {},
      inputFieldOrder: ['command'],
      yamlSnippetFields: ['command']
    }
  }
]

describe('automation YAML schema', () => {
  it('includes command-specific input schemas on action steps', () => {
    const schema = buildAutomationYamlSchema(commands)
    const actionStep = stepVariants(schema)[0] as Record<string, unknown>
    const properties = actionStep.properties as Record<string, Record<string, unknown>>
    const withProperties = properties.with.properties as Record<string, Record<string, unknown>>

    expect(properties.uses.enum).toEqual(['android.viewerCommand'])
    expect(withProperties.command.anyOf).toEqual([
      { type: 'string', enum: ['back', 'home', 'wake'] },
      expect.objectContaining({ required: ['$ref'] })
    ])
  })

  it('accepts a retired run context key of a saved workflow without suggesting it', () => {
    type KeySchema = { anyOf: { enum: string[]; doNotSuggest?: boolean }[] }
    type ValueRef = { oneOf: { properties: { source: { enum: string[] }; key: KeySchema } }[] }
    const steps = stepVariants(buildAutomationYamlSchema(commands)) as { properties: { value?: ValueRef } }[]
    const variants = steps.find(step => step.properties.value)?.properties.value?.oneOf ?? []
    const runContext = variants.find(variant => variant.properties.source.enum.includes('runContext'))
    const [offered, retired] = runContext?.properties.key.anyOf ?? []
    expect(offered.enum).toContain('targetDeviceId')
    expect(offered.enum).not.toContain('device.packageName')
    expect(retired).toEqual({ enum: ['device.packageName'], doNotSuggest: true })
  })

  it('offers typed workflow input references on string data fields', () => {
    const schema = buildAutomationYamlSchema([
      { ...commands[0], uses: 'android.assertTextExists', inputSchema: { properties: { text: { type: 'string' } } } }
    ])
    const action = stepVariants(schema)[0] as { properties: { with: { properties: { text: { anyOf: unknown[] } } } } }
    expect(action.properties.with.properties.text.anyOf).toContainEqual(
      expect.objectContaining({ required: ['$input'] })
    )
  })

  it('declares format v3 with its machine types, and does not suggest the one that is not available', () => {
    type InputSchema = { properties: { type: unknown }; allOf: unknown[] }
    const { properties } = buildAutomationYamlSchema(commands) as unknown as {
      properties: {
        apiVersion: unknown
        kind: unknown
        spec: { required: string[]; properties: { inputs: { maxItems: number; items: InputSchema } } }
      }
    }
    expect([properties.apiVersion, properties.kind]).toEqual([
      { enum: ['rebroid.io/automation/v3'] },
      { enum: ['Workflow'] }
    ])
    const { inputs } = properties.spec.properties
    expect(properties.spec.required).toContain('inputs')
    expect(inputs.maxItems).toBe(33)
    expect(inputs.items.properties.type).toEqual({
      anyOf: [{ enum: ['text', 'secret', 'android', 'virtual-machine'] }, { enum: ['docker'], doNotSuggest: true }]
    })
    expect(inputs.items.allOf).toContainEqual({
      if: { properties: { type: { enum: ['android', 'docker', 'virtual-machine'] } } },
      then: { properties: { required: { enum: [true] } } }
    })
  })

  it('keeps command defaults on the command input schema', () => {
    const schema = buildAutomationYamlSchema(commands)
    const actionStep = stepVariants(schema)[0] as Record<string, unknown>
    const properties = actionStep.properties as Record<string, Record<string, unknown>>

    expect(properties.with.default).toEqual({})
    expect((schema.definitions as Record<string, Record<string, unknown>>).step.defaultSnippets).toBeUndefined()
  })

  it('allows server-generated action ids and optional input blocks without required fields', () => {
    const schema = buildAutomationYamlSchema([
      {
        ...commands[0],
        inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
        editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
      }
    ])
    const actionStep = stepVariants(schema)[0] as Record<string, unknown>

    expect(actionStep.required).toEqual(['uses'])
  })

  it('requires action input blocks when non-default fields are required', () => {
    const schema = buildAutomationYamlSchema(commands)
    const actionStep = stepVariants(schema)[0] as Record<string, unknown>

    expect(actionStep.required).toEqual(['uses', 'with'])
  })

  it('allows count repeat steps to omit maxIterations', () => {
    const schema = buildAutomationYamlSchema(commands)
    const repeatStep = stepVariants(schema)[3] as Record<string, unknown>
    const repeatVariants = repeatStep.oneOf as Array<Record<string, unknown>>

    expect(repeatVariants[0]?.required).toEqual(['type', 'count', 'steps'])
    expect(repeatVariants[1]?.required).toEqual(['type', 'while', 'maxIterations', 'steps'])
  })
})

const stepVariants = (schema: Record<string, unknown>) => {
  const definitions = schema.definitions as Record<string, Record<string, unknown>>
  const step = definitions.step
  return step.oneOf as unknown[]
}
