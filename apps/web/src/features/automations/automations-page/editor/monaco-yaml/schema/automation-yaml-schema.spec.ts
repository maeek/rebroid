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

  it('offers typed workflow input references on string data fields', () => {
    const schema = buildAutomationYamlSchema([
      { ...commands[0], uses: 'assert.textExists', inputSchema: { properties: { text: { type: 'string' } } } }
    ])
    const action = stepVariants(schema)[0] as { properties: { with: { properties: { text: { anyOf: unknown[] } } } } }
    expect(action.properties.with.properties.text.anyOf).toContainEqual(
      expect.objectContaining({ required: ['$input'] })
    )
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
