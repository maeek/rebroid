import { createTranslator } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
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

const execCommand: AutomationCommand = {
  uses: 'container.exec',
  label: 'Run command in container',
  description: 'Runs a program with its arguments.',
  requiredPermissions: ['automations:run'],
  administratorOnly: true,
  needs: ['exec'],
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'array', minItems: 1, items: { type: 'string' } },
      user: { type: 'string' },
      timeoutMs: { type: 'integer', default: 60000 }
    },
    required: ['command'],
    additionalProperties: false
  },
  outputs: [],
  editor: {
    inputDefaults: { timeoutMs: 60000 },
    inputFieldOrder: ['command', 'user', 'timeoutMs'],
    yamlSnippetFields: ['command', 'timeoutMs']
  }
}

describe('automation YAML validation markers', () => {
  it('reads the entries of a command as text, also ones that look like settings', () => {
    const value = workflowYaml('container.exec', [
      '        command:',
      '          - curl',
      '          - --silent',
      '          - timeoutMs:x',
      '          - http://user:secret@host',
      '          - "-H: a"',
      '        user: app'
    ])
    expect(validate(value, {}, [execCommand])).toEqual([])
  })

  it('reads the source once while validating many command inputs', () => {
    const steps = Array.from(
      { length: 100 },
      (_, index) => `    - id: step-${index}
      uses: ai.run
      with:
        prompt: Inspect`
    )
    const model = new TextModelStub(`spec:
  steps:
${steps.join('\n')}`)
    const readSource = vi.spyOn(model, 'getValue')
    validateAutomationYamlModel({
      monaco,
      model: model as unknown as Monaco.editor.ITextModel,
      commands,
      schema: {},
      t,
      typeName
    })

    expect(readSource).toHaveBeenCalledTimes(1)
  })

  it('puts one info marker on text in an older format, and accepts its old step names', () => {
    const older = `apiVersion: rebroid.io/automation/v2
kind: AndroidAutomation
metadata: { name: Swipe }
spec:
  steps:
    - uses: android.swipeNormalized
    - uses: android.unknown`
    const format = (value: string) =>
      validate(value, automationSchema).map(({ severity, message, startLineNumber }) => [
        severity,
        message.split(':')[0],
        startLineNumber
      ])
    expect(format(older)).toEqual([
      [2, 'This is an older format. Saving converts it.', 1],
      [8, 'Expected one of', 7]
    ])
    expect(format(older.replace('/v2', '/v3')).map(([severity, , line]) => [severity, line])).toEqual([
      [8, 2],
      [8, 6],
      [8, 7]
    ])
  })

  it('marks a step that does not work on the declared type, also in an older format', () => {
    const power = { ...commands[0], uses: 'machine.start', needs: ['start' as const], inputSchema: {} }
    const marks = (value: string) =>
      validate(value, automationSchema, [...commands, power]).map(({ message, startLineNumber, startColumn }) => [
        message,
        startLineNumber,
        startColumn
      ])
    const declared = (type: string) => `apiVersion: rebroid.io/automation/v3
kind: Workflow
spec:
  inputs:
    - { key: machine, type: ${type}, required: true }
  steps:
    - uses: screen.swipe
    - uses: machine.start`
    expect(marks(declared('virtual-machine'))).toEqual([['This step does not work on: Virtual machine', 7, 13]])
    expect(marks(declared('android'))).toEqual([['This step does not work on: Android', 8, 13]])
    expect(marks('spec:\n  steps:\n    - uses: machine.start')).toEqual([])
    const older =
      'apiVersion: rebroid.io/automation/v2\nkind: AndroidAutomation\nspec:\n  steps:\n    - uses: screen.swipe'
    expect(marks(older)).toHaveLength(1)
  })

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

  it('marks a machine that is optional or has a default', () => {
    const inputs = (machine: string) => `apiVersion: rebroid.io/automation/v3
spec:
  inputs:
    - ${machine}
    - { key: title, type: text, required: false, default: beta }`
    const rule = 'The machine is always required and has no default.'
    const marks = (machine: string) =>
      validate(inputs(machine)).map(({ message, startLineNumber, startColumn }) => [
        message,
        startLineNumber,
        startColumn
      ])
    expect(marks('{ key: machine, type: android, required: true }')).toEqual([])
    expect(marks('{ key: machine, type: android }')).toEqual([])
    expect(marks('{ type: android, required: false, default: x }')).toEqual([
      [rule, 4, 24],
      [rule, 4, 41]
    ])
  })

  it('accepts nested screen.swipe point fields', () => {
    const messages = validate(
      workflowYaml('screen.swipe', [
        '        start:',
        '          x: 0.5',
        '          y: 0.8',
        '        end:',
        '          x: 0.5',
        '          y: 0.2',
        '        durationMs: 300'
      ])
    ).map(marker => marker.message)

    expect(messages).not.toContain('Unknown property: x')
    expect(messages).not.toContain('Unknown property: y')
  })

  it('reports real unknown nested command input fields', () => {
    const messages = validate(
      workflowYaml('vision.locate', [
        '        query: Login',
        '        region:',
        '          left: 0',
        '          top: 0',
        '          bottom: 1'
      ])
    ).map(marker => marker.message)

    expect(messages).toContain('Unknown property: bottom')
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
