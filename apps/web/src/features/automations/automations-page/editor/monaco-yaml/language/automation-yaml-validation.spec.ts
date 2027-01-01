import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { buildAutomationYamlSchema } from '../schema/automation-yaml-schema'
import { validateAutomationYamlModel } from './automation-yaml-validation'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type * as Monaco from 'monaco-editor'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'automationEditor.yaml' })
const names = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'sharedUi.machineType' })
const typeName = (type: WorkflowMachineType) => names('name', { type })

const monaco = {
  MarkerSeverity: { Error: 8, Info: 2 },
  Position: class {
    constructor(
      public readonly lineNumber: number,
      public readonly column: number
    ) {}
  }
} as unknown as typeof Monaco

class TextModelStub {
  private readonly lines: string[]

  constructor(private readonly value: string) {
    this.lines = value.split('\n')
  }

  getValue() {
    return this.value
  }

  getLineContent(lineNumber: number) {
    return this.lines[lineNumber - 1] ?? ''
  }

  getLineCount() {
    return this.lines.length
  }

  getLineMaxColumn(lineNumber: number) {
    return this.getLineContent(lineNumber).length + 1
  }

  getPositionAt(offset: number) {
    const before = this.value.slice(0, offset).split('\n')
    return { lineNumber: before.length, column: before[before.length - 1].length + 1 }
  }

  getOffsetAt(position: Monaco.Position) {
    let offset = 0
    for (let lineNumber = 1; lineNumber < position.lineNumber; lineNumber += 1) {
      offset += this.getLineContent(lineNumber).length + 1
    }
    return offset + position.column - 1
  }
}

const commands: AutomationCommand[] = [
  {
    uses: 'screen.swipe',
    label: 'Swipe normalized',
    description: 'Swipes between normalized coordinates.',
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {
      type: 'object',
      properties: {
        start: {
          type: 'object',
          properties: {
            x: { type: 'number', minimum: 0, maximum: 1 },
            y: { type: 'number', minimum: 0, maximum: 1 }
          },
          required: ['x', 'y'],
          additionalProperties: false
        },
        end: {
          type: 'object',
          properties: {
            x: { type: 'number', minimum: 0, maximum: 1 },
            y: { type: 'number', minimum: 0, maximum: 1 }
          },
          required: ['x', 'y'],
          additionalProperties: false
        },
        durationMs: { type: 'integer', default: 300 }
      },
      required: ['start', 'end'],
      additionalProperties: false
    },
    outputs: [],
    editor: {
      inputDefaults: { durationMs: 300 },
      inputFieldOrder: ['start', 'end', 'durationMs'],
      yamlSnippetFields: ['start', 'end', 'durationMs']
    }
  },
  {
    uses: 'vision.locate',
    label: 'Locate',
    description: 'Finds visible UI elements.',
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        region: {
          type: 'object',
          properties: {
            left: { type: 'number' },
            top: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' }
          },
          required: ['left', 'top', 'width', 'height'],
          additionalProperties: false
        }
      },
      required: ['query'],
      additionalProperties: false
    },
    outputs: [],
    editor: {
      inputDefaults: {},
      inputFieldOrder: ['query', 'region'],
      yamlSnippetFields: ['query']
    }
  },
  {
    uses: 'ai.run',
    label: 'AI run',
    description: 'Runs an AI harness.',
    requiredPermissions: ['automations:run-ai'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        conversation: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              role: { type: 'string', enum: ['user', 'assistant'] },
              content: { type: 'string' }
            },
            required: ['role', 'content'],
            additionalProperties: false
          }
        }
      },
      required: ['prompt'],
      additionalProperties: false
    },
    outputs: [],
    editor: {
      inputDefaults: {},
      inputFieldOrder: ['prompt', 'conversation'],
      yamlSnippetFields: ['prompt']
    }
  }
]

describe('automation YAML validation markers', () => {
  it('marks a state that the declared type does not have, and not the step', () => {
    const wait = {
      ...commands[0],
      uses: 'machine.waitForState',
      needs: ['state' as const],
      inputSchema: {
        type: 'object',
        properties: { state: { type: 'string', enum: ['running', 'shut-off', 'guest-agent', 'healthy'] } }
      }
    }
    const marks = (type: string, state: string) =>
      validate(
        `apiVersion: rebroid.io/automation/v3
kind: Workflow
spec:
  inputs:
    - { key: machine, type: ${type}, required: true }
  steps:
    - uses: machine.waitForState
      with:
        state: ${state}`,
        automationSchema,
        [wait]
      ).map(({ message, startLineNumber, startColumn, endColumn }) => [
        message,
        startLineNumber,
        startColumn,
        endColumn
      ])
    expect(marks('docker', 'guest-agent')).toEqual([['This state does not exist on: Docker', 9, 16, 27]])
    expect(marks('docker', 'healthy')).toEqual([])
    expect(marks('virtual-machine', 'guest-agent')).toEqual([])
  })

  it('still marks text in an older format that cannot be read whole', () => {
    const older = (message: string) => `apiVersion: rebroid.io/automation/v2
kind: AndroidAutomation
spec:
  steps: &steps
    - uses: android.unknown
      with: { message: ${message} }
      onFailure: *steps`
    for (const message of ['*bold*', 'plain'])
      expect(validate(older(message), automationSchema).map(({ startLineNumber }) => startLineNumber)).toEqual([1, 5])
  })

  it('knows the blocks, and asks for a machine only outside of them', () => {
    const listImages: AutomationCommand = {
      ...commands[0],
      uses: 'rebroid.docker.updateContainer',
      needs: [],
      inputSchema: {
        type: 'object',
        properties: {
          container: { anyOf: [{ type: 'object', properties: { kind: { enum: ['container'] }, name: {} } }] },
          pull: { type: 'string', enum: ['always', 'missing'] }
        },
        required: ['container'],
        additionalProperties: false
      }
    }
    const available = [...commands, listImages]
    const text = (machineType: string, more = '') => `apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Blocks
spec:
  inputs:
    - key: box
      type: resource
      kind: container
      required: true
  steps:
    - id: update
      name: Update it
      uses: rebroid.docker.updateContainer
      keep: true
      with:
        container:
          kind: container
          name: web
        pull:
          $ref:
            source: runContext
            key: run.date
    - id: each
      type: repeat
      forEach:
        items:
          source: stepOutput
          stepId: update
          outputKey: containers
        where:
          - key: name
            operator: contains
            value: web
        skip: 1
      maxIterations: 10
      steps:
        - id: on-machines
          type: machines
          machineType: ${machineType}
          on:
            - kind: device
              id: one
          onMachineFailure: stop${more}
          steps:
            - uses: vision.locate
              with:
                query: Settings
    - id: end
      type: always
      steps:
        - uses: rebroid.docker.updateContainer
          with:
            container:
              $input: box`
    const marks = (...input: Parameters<typeof text>) =>
      validate(text(...input), buildAutomationYamlSchema(available), available).map(({ message, startLineNumber }) => [
        message,
        startLineNumber
      ])
    expect(marks('android')).toEqual([])
    expect(marks('docker')).toEqual([['This step does not work on: Docker', 46]])
    expect(marks('android', '\n          whenBusy: wait\n          retries: 2')).toEqual([
      ['Expected one of: fail, skip', 45],
      ['Unknown property: retries', 46]
    ])
    const outside = validate(workflowYaml('vision.locate', ['        query: Settings']), {})
    expect(outside.map(({ message }) => message)).toEqual([
      'This step needs a machine. Declare one in spec.inputs, or put the step in a machines block.'
    ])
  })

  it('validates enum values inside array item objects', () => {
    const messages = validate(
      workflowYaml('ai.run', [
        '        prompt: Inspect',
        '        conversation:',
        '          - role: system',
        '            content: Hello'
      ])
    ).map(marker => marker.message)

    expect(messages).toContain('Expected one of: user, assistant')
  })
})

const workflowYaml = (uses: string, withLines: string[]) => `apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Test
spec:
  steps:
    - uses: ${uses}
      with:
${withLines.join('\n')}`

const automationSchema = {
  properties: { apiVersion: { enum: ['rebroid.io/automation/v3'] }, kind: { enum: ['Workflow'] } }
}

const validate = (value: string, schema = {}, available = commands) =>
  validateAutomationYamlModel({
    monaco,
    model: new TextModelStub(value) as unknown as Monaco.editor.ITextModel,
    commands: available,
    schema,
    t,
    typeName
  })
