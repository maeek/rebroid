import { acceptsWorkflowInput, actionInputBindingType } from '@rebroid/core/automation/command-registry'
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  AUTOMATION_STEP_TIMEOUT_MAX_MS,
  AUTOMATION_STEP_TIMEOUT_MIN_MS
} from '@rebroid/core/automation/definition'
import { workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { isManagementStep, managedKinds } from '@rebroid/core/automation/management/action'
import {
  conditionOperators,
  retiredRunContextKeys,
  runContextOutputs,
  runEndOutputs,
  runTargetOutput,
  unaryOperators
} from '@rebroid/core/automation/metadata'
import {
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  workflowInputKeyPattern
} from '@rebroid/core/automation/workflow-inputs'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import type { AutomationCommand } from '@/shared/contracts/automation'

type JsonSchema = Record<string, unknown>

const longestStepName = 120

const inputKeySchema = { type: 'string', pattern: workflowInputKeyPattern.source }

const literalSchema: JsonSchema = {
  type: 'object',
  required: ['source'],
  properties: { source: { enum: ['literal'] }, value: {} },
  additionalProperties: false
}

const runContextSchema: JsonSchema = {
  type: 'object',
  required: ['source', 'key'],
  properties: {
    source: { enum: ['runContext'] },
    key: {
      anyOf: [
        { enum: [...runContextOutputs, runTargetOutput, ...runEndOutputs].map(output => output.key) },
        { enum: retiredRunContextKeys, doNotSuggest: true }
      ]
    }
  },
  additionalProperties: false
}

const stepOutputSchema: JsonSchema = {
  type: 'object',
  required: ['source', 'stepId', 'outputKey'],
  properties: {
    source: { enum: ['stepOutput'] },
    stepId: { type: 'string', minLength: 1 },
    outputKey: { type: 'string', minLength: 1 }
  },
  additionalProperties: false
}

const inputValueSchema: JsonSchema = {
  type: 'object',
  required: ['source', 'key'],
  properties: { source: { enum: ['input'] }, key: inputKeySchema },
  additionalProperties: false
}

const valueRefSchema: JsonSchema = { oneOf: [literalSchema, runContextSchema, stepOutputSchema, inputValueSchema] }

const inputBindingSchema = {
  type: 'object',
  required: ['$ref'],
  properties: { $ref: { oneOf: [stepOutputSchema, runContextSchema] } },
  additionalProperties: false
}

const workflowInputSchema = {
  type: 'object',
  required: ['$input'],
  properties: { $input: inputKeySchema },
  additionalProperties: false
}

/** Text with values in it, such as `backup-{run.date}`. */
const textTemplateSchema = {
  type: 'object',
  required: ['$text'],
  properties: { $text: { type: 'string' } },
  additionalProperties: false
}

/** Every field of a step that manages something takes a value from the run. */
const managementBindings = [inputBindingSchema, workflowInputSchema, textTemplateSchema]

const inputSchemaWithBindings = (command: AutomationCommand) => {
  const schema = command.inputSchema
  const properties = schema.properties
  if (!properties || typeof properties !== 'object') return schema
  if (isManagementStep(command.uses) || command.uses === workflowRunUses)
    return {
      ...schema,
      properties: Object.fromEntries(
        Object.entries(properties).map(([key, property]) => [key, { anyOf: [property, ...managementBindings] }])
      )
    }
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

const stepListSchema: JsonSchema = { type: 'array', items: { $ref: '#/definitions/step' } }
const filledStepListSchema: JsonSchema = { ...stepListSchema, minItems: 1 }

const identitySchema = {
  id: { type: 'string', description: 'Unique step identifier.' },
  name: { type: 'string', minLength: 1, maxLength: longestStepName, description: 'The name shown for the step.' }
}

const maxIterationsSchema = { type: 'integer', minimum: 1, maximum: 1000 }

const repeatSchema = (required: string[], properties: JsonSchema): JsonSchema => ({
  type: 'object',
  required: ['type', ...required, 'steps'],
  properties: { ...identitySchema, type: { enum: ['repeat'] }, ...properties, steps: filledStepListSchema },
  additionalProperties: false
})

const forEachSchema: JsonSchema = {
  type: 'object',
  required: ['items'],
  properties: {
    items: { anyOf: [{ type: 'array' }, runContextSchema, stepOutputSchema, inputValueSchema] },
    where: {
      type: 'array',
      items: {
        type: 'object',
        required: ['key', 'operator'],
        properties: { key: { type: 'string', minLength: 1 }, operator: { enum: conditionOperators }, value: {} },
        additionalProperties: false
      }
    },
    skip: { type: 'integer', minimum: 0 },
    limit: { type: 'integer', minimum: 1, maximum: 1000 }
  },
  additionalProperties: false
}

const machinesSchema: JsonSchema = {
  type: 'object',
  required: ['type', 'machineType', 'on', 'steps'],
  properties: {
    ...identitySchema,
    type: { enum: ['machines'] },
    machineType: { enum: workflowMachineTypes },
    on: { anyOf: [{ type: 'array', minItems: 1 }, runContextSchema, stepOutputSchema, inputValueSchema] },
    startIfNeeded: { type: 'boolean', description: 'Starts an Android device that does not run.' },
    whenBusy: { enum: ['fail', 'skip'], description: 'When something else uses a machine. Defaults to fail.' },
    onMachineFailure: {
      enum: ['finish', 'stop', 'ignore'],
      description: 'finish does the other machines and then fails. It is the default.'
    },
    steps: filledStepListSchema
  },
  additionalProperties: false
}

const alwaysSchema: JsonSchema = {
  type: 'object',
  required: ['type', 'steps'],
  properties: { ...identitySchema, type: { enum: ['always'] }, steps: filledStepListSchema },
  additionalProperties: false
}

/** continue, stop or fail, or a branch of steps that runs before the workflow continues. */
const stepOutcomeSchema: JsonSchema = {
  oneOf: [
    { enum: ['continue', 'stop', 'fail'] },
    {
      type: 'object',
      required: ['steps'],
      properties: { steps: filledStepListSchema },
      additionalProperties: false
    }
  ]
}

const inputDeclarationSchema = (types: readonly string[], properties: JsonSchema, required: string[] = []) => ({
  type: 'object',
  required: ['key', 'type', ...required],
  properties: { key: inputKeySchema, type: { enum: types }, ...properties },
  additionalProperties: false
})

export const buildAutomationYamlSchema = (commands: AutomationCommand[]): JsonSchema => {
  const actionSteps = commands.map(command => {
    const required = requiredPropertiesOf(command.inputSchema).length > 0 ? ['uses', 'with'] : ['uses']

    return {
      type: 'object',
      required,
      properties: {
        ...identitySchema,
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
        keep: {
          enum: [true],
          description: 'What the step creates stays after the run, and is not reported as left behind.'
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
        required: ['steps'],
        properties: {
          inputs: {
            type: 'array',
            // The machine does not count as one of the values.
            maxItems: maxWorkflowInputs + 1,
            items: {
              oneOf: [
                inputDeclarationSchema(['text'], {
                  required: { type: 'boolean' },
                  default: { type: 'string', maxLength: maxWorkflowInputValueLength }
                }),
                inputDeclarationSchema(['secret'], { required: { type: 'boolean' } }),
                inputDeclarationSchema(workflowMachineTypes, { required: { enum: [true] } }),
                inputDeclarationSchema(['resource'], { kind: { enum: managedKinds }, required: { type: 'boolean' } }, [
                  'kind'
                ])
              ]
            }
          },
          steps: filledStepListSchema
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
              ...identitySchema,
              type: { enum: ['condition'] },
              condition: conditionExpressionSchema,
              then: filledStepListSchema,
              else: stepListSchema
            },
            additionalProperties: false
          },
          {
            type: 'object',
            required: ['type', 'value', 'cases'],
            properties: {
              ...identitySchema,
              type: { enum: ['switch'] },
              value: valueRefSchema,
              cases: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['value', 'steps'],
                  properties: {
                    value: {},
                    steps: filledStepListSchema
                  },
                  additionalProperties: false
                }
              },
              default: stepListSchema
            },
            additionalProperties: false
          },
          repeatSchema(['count'], { count: { type: 'integer', minimum: 1 }, maxIterations: maxIterationsSchema }),
          repeatSchema(['while', 'maxIterations'], {
            while: conditionExpressionSchema,
            maxIterations: maxIterationsSchema
          }),
          repeatSchema(['forEach', 'maxIterations'], { forEach: forEachSchema, maxIterations: maxIterationsSchema }),
          machinesSchema,
          alwaysSchema,
          {
            type: 'object',
            required: ['type', 'target', 'maxJumps'],
            properties: {
              ...identitySchema,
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
