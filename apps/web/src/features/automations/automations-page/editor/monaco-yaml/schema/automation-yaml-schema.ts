import { acceptsWorkflowInput, actionInputBindingType } from '@rebroid/core/automation/command-registry'
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  AUTOMATION_STEP_TIMEOUT_MAX_MS,
  AUTOMATION_STEP_TIMEOUT_MIN_MS
} from '@rebroid/core/automation/definition'
import { availableMachineTypes, workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import {
  conditionOperators,
  retiredRunContextKeys,
  runContextOutputs,
  unaryOperators
} from '@rebroid/core/automation/metadata'
import {
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  workflowInputKeyPattern
} from '@rebroid/core/automation/workflow-inputs'
import type { AutomationCommand } from '@/shared/contracts/automation'

type JsonSchema = Record<string, unknown>

const valueRefSchema: JsonSchema = {
  oneOf: [
    {
      type: 'object',
      required: ['source'],
      properties: {
        source: { enum: ['literal'] },
        value: {}
      },
      additionalProperties: false
    },
    {
      type: 'object',
      required: ['source', 'key'],
      properties: {
        source: { enum: ['runContext'] },
        key: {
          anyOf: [
            { enum: runContextOutputs.map(output => output.key) },
            { enum: retiredRunContextKeys, doNotSuggest: true }
          ]
        }
      },
      additionalProperties: false
    },
    {
      type: 'object',
      required: ['source', 'stepId', 'outputKey'],
      properties: {
        source: { enum: ['stepOutput'] },
        stepId: { type: 'string' },
        outputKey: { type: 'string' }
      },
      additionalProperties: false
    }
  ]
}

const inputBindingSchema = {
  type: 'object',
  required: ['$ref'],
  properties: {
    $ref: {
      type: 'object',
      required: ['source', 'stepId', 'outputKey'],
      properties: {
        source: { enum: ['stepOutput'] },
        stepId: { type: 'string', minLength: 1 },
        outputKey: { type: 'string', minLength: 1 }
      },
      additionalProperties: false
    }
  },
  additionalProperties: false
}

const workflowInputSchema = {
  type: 'object',
  required: ['$input'],
  properties: { $input: { type: 'string', pattern: workflowInputKeyPattern.source } },
  additionalProperties: false
}

const inputSchemaWithBindings = (command: AutomationCommand) => {
  const schema = command.inputSchema
  const properties = schema.properties
  if (!properties || typeof properties !== 'object') return schema
  return {
    ...schema,
    properties: Object.fromEntries(
      Object.entries(properties).map(([key, property]) => [
        key,
        actionInputBindingType(command.uses, key, property)
          ? {
              anyOf: [
                property,
                inputBindingSchema,
                ...(actionInputBindingType(command.uses, key, property) === 'string' &&
                acceptsWorkflowInput(command.uses, key, 'text')
                  ? [workflowInputSchema]
                  : [])
              ]
            }
          : property
      ])
    )
  }
}

const nonUnaryConditionOperators = conditionOperators.filter(operator => !unaryOperators.has(operator))

const conditionRuleSchema: JsonSchema = {
  oneOf: [
    {
      type: 'object',
      required: ['value', 'operator'],
      properties: {
        value: valueRefSchema,
        operator: { enum: [...unaryOperators] }
      },
      additionalProperties: false
    },
    {
      type: 'object',
      required: ['value', 'operator', 'compare'],
      properties: {
        value: valueRefSchema,
        operator: { enum: nonUnaryConditionOperators },
        compare: valueRefSchema
      },
      additionalProperties: false
    }
  ]
}

const conditionExpressionSchema: JsonSchema = {
  type: 'object',
  required: ['groups'],
  properties: {
    groups: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['conditions'],
        properties: {
          conditions: {
            type: 'array',
            minItems: 1,
            items: conditionRuleSchema
          }
        },
        additionalProperties: false
      }
    }
  },
  additionalProperties: false
}

/** continue, stop or fail, or a branch of steps that runs before the workflow continues. */
const stepOutcomeSchema: JsonSchema = {
  oneOf: [
    { enum: ['continue', 'stop', 'fail'] },
    {
      type: 'object',
      required: ['steps'],
      properties: { steps: { type: 'array', minItems: 1, items: { $ref: '#/definitions/step' } } },
      additionalProperties: false
    }
  ]
}

export const buildAutomationYamlSchema = (commands: AutomationCommand[]): JsonSchema => {
  const actionSteps = commands.map(command => {
    const required = requiredPropertiesOf(command.inputSchema).length > 0 ? ['uses', 'with'] : ['uses']

    return {
      type: 'object',
      required,
      properties: {
        id: { type: 'string', description: 'Unique step identifier.' },
        uses: { enum: [command.uses], description: command.description },
        with: {
          description: `${command.label} input.`,
          default: command.editor.inputDefaults,
          ...inputSchemaWithBindings(command)
        },
        timeoutMs: {
          type: 'integer',
          minimum: AUTOMATION_STEP_TIMEOUT_MIN_MS,
          maximum: AUTOMATION_STEP_TIMEOUT_MAX_MS,
          description: 'Ends the step as timed out after this many milliseconds.'
        },
        onSuccess: { ...stepOutcomeSchema, description: 'After the step succeeds. Defaults to continue.' },
        onFailure: { ...stepOutcomeSchema, description: 'After the step fails. Defaults to fail.' },
        onTimeout: { ...stepOutcomeSchema, description: 'After the step times out. Defaults to the failure outcome.' }
      },
      additionalProperties: false
    }
  })

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: 'rebroid-automation.schema.json',
    title: 'Rebroid automation',
    type: 'object',
    required: ['apiVersion', 'kind', 'metadata', 'spec'],
    properties: {
      apiVersion: { enum: [AUTOMATION_API_VERSION] },
      kind: { enum: [AUTOMATION_KIND] },
      metadata: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          tags: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'color'],
              properties: {
                name: { type: 'string', minLength: 1, maxLength: 48 },
                color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }
              },
              additionalProperties: false
            },
            uniqueItems: true
          }
        },
        additionalProperties: false
      },
      spec: {
        type: 'object',
        required: ['inputs', 'steps'],
        properties: {
          inputs: {
            type: 'array',
            minItems: 1,
            // The machine does not count as one of the values.
            maxItems: maxWorkflowInputs + 1,
            items: {
              type: 'object',
              required: ['key', 'type'],
              properties: {
                key: { type: 'string', pattern: workflowInputKeyPattern.source },
                type: {
                  anyOf: [
                    { enum: ['text', 'secret', ...availableMachineTypes] },
                    {
                      enum: workflowMachineTypes.filter(type => !availableMachineTypes.includes(type)),
                      doNotSuggest: true
                    }
                  ]
                },
                required: { type: 'boolean' },
                default: { type: 'string', maxLength: maxWorkflowInputValueLength }
              },
              allOf: [
                {
                  if: { properties: { type: { enum: ['secret', ...workflowMachineTypes] } } },
                  then: { not: { required: ['default'] } }
                },
                {
                  if: { properties: { type: { enum: workflowMachineTypes } } },
                  then: { properties: { required: { enum: [true] } } }
                }
              ],
              additionalProperties: false
            }
          },
          steps: {
            type: 'array',
            minItems: 1,
            items: { $ref: '#/definitions/step' }
          }
        },
        additionalProperties: false
      }
    },
    additionalProperties: false,
    definitions: {
      step: {
        oneOf: [
          ...actionSteps,
          {
            type: 'object',
            required: ['type', 'condition', 'then'],
            properties: {
              id: { type: 'string' },
              type: { enum: ['condition'] },
              condition: conditionExpressionSchema,
              then: { type: 'array', minItems: 1, items: { $ref: '#/definitions/step' } },
              else: { type: 'array', items: { $ref: '#/definitions/step' } }
            },
            additionalProperties: false
          },
          {
            type: 'object',
            required: ['type', 'value', 'cases'],
            properties: {
              id: { type: 'string' },
              type: { enum: ['switch'] },
              value: valueRefSchema,
              cases: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['value', 'steps'],
                  properties: {
                    value: {},
                    steps: { type: 'array', minItems: 1, items: { $ref: '#/definitions/step' } }
                  },
                  additionalProperties: false
                }
              },
              default: { type: 'array', items: { $ref: '#/definitions/step' } }
            },
            additionalProperties: false
          },
          {
            oneOf: [
              {
                type: 'object',
                required: ['type', 'count', 'steps'],
                properties: {
                  id: { type: 'string' },
                  type: { enum: ['repeat'] },
                  count: { type: 'integer', minimum: 1 },
                  maxIterations: { type: 'integer', minimum: 1, maximum: 1000 },
                  steps: { type: 'array', minItems: 1, items: { $ref: '#/definitions/step' } }
                },
                additionalProperties: false
              },
              {
                type: 'object',
                required: ['type', 'while', 'maxIterations', 'steps'],
                properties: {
                  id: { type: 'string' },
                  type: { enum: ['repeat'] },
                  while: conditionExpressionSchema,
                  maxIterations: { type: 'integer', minimum: 1, maximum: 1000 },
                  steps: { type: 'array', minItems: 1, items: { $ref: '#/definitions/step' } }
                },
                additionalProperties: false
              }
            ]
          },
          {
            type: 'object',
            required: ['type', 'target', 'maxJumps'],
            properties: {
              id: { type: 'string' },
              type: { enum: ['ref'] },
              target: { type: 'string', minLength: 1 },
              maxJumps: { type: 'integer', minimum: 1, maximum: 1000 }
            },
            additionalProperties: false
          }
        ]
      }
    }
  }
}

export const buildAutomationActionInputYamlSchema = (command?: AutomationCommand): JsonSchema => ({
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: `rebroid-action-input-${command?.uses ?? 'unknown'}.schema.json`,
  title: command ? `${command.label} input` : 'Action input',
  ...(command ? inputSchemaWithBindings(command) : { type: 'object', additionalProperties: true })
})

const requiredPropertiesOf = (schema: unknown): string[] =>
  schema && typeof schema === 'object' && !Array.isArray(schema) && Array.isArray((schema as JsonSchema).required)
    ? ((schema as JsonSchema).required as unknown[]).filter((item): item is string => typeof item === 'string')
    : []
