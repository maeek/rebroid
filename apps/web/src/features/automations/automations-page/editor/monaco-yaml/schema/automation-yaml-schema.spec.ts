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
  it('requires action input blocks when non-default fields are required', () => {
    const schema = buildAutomationYamlSchema(commands)
    const actionStep = stepVariants(schema)[0] as Record<string, unknown>

    expect(actionStep.required).toEqual(['uses', 'with'])
  })
})

const stepVariants = (schema: Record<string, unknown>) => {
  const definitions = schema.definitions as Record<string, Record<string, unknown>>
  const step = definitions.step
  return step.oneOf as unknown[]
}
