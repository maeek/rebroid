import { createTranslator } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { buildAutomationYamlSchema } from '../schema/automation-yaml-schema'
import { createAutomationYamlCompletionProvider } from './automation-yaml-completions'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type * as Monaco from 'monaco-editor'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'automationEditor.yaml' })

const monaco = {
  languages: {
    CompletionItemInsertTextRule: { KeepWhitespace: 1, InsertAsSnippet: 4 },
    CompletionItemKind: { EnumMember: 12, Property: 9, Snippet: 27 }
  },
  Range: class {
    constructor(
      public readonly startLineNumber: number,
      public readonly startColumn: number,
      public readonly endLineNumber: number,
      public readonly endColumn: number
    ) {}
  }
} as unknown as typeof Monaco

class TextModelStub {
  private readonly value: string
  private readonly lines: string[]

  constructor(value: string) {
    this.value = value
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
}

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
  },
  {
    uses: 'network.resetPolicy',
    label: 'Reset policy',
    description: 'Resets network policy.',
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputs: [{ key: 'summary', label: 'Summary', type: 'string', description: 'Step summary.' }],
    editor: {
      inputDefaults: {},
      inputFieldOrder: [],
      yamlSnippetFields: []
    }
  },
  {
    uses: 'android.swipe',
    label: 'Swipe',
    description: 'Swipes between two coordinates.',
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: {
      type: 'object',
      properties: {
        x1: { type: 'number' },
        y1: { type: 'number' },
        x2: { type: 'number' },
        y2: { type: 'number' },
        durationMs: { type: 'integer', default: 300 }
      },
      required: ['x1', 'y1', 'x2', 'y2'],
      additionalProperties: false
    },
    outputs: [{ key: 'summary', label: 'Summary', type: 'string', description: 'Step summary.' }],
    editor: {
      inputDefaults: { durationMs: 300 },
      inputFieldOrder: ['x1', 'y1', 'x2', 'y2', 'durationMs'],
      yamlSnippetFields: ['x1', 'y1', 'x2', 'y2', 'durationMs']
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
    outputs: [{ key: 'summary', label: 'Summary', type: 'string', description: 'Step summary.' }],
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

describe('automation YAML completions', () => {
  it('writes a command as a list of a program and its arguments', () => {
    const value = 'spec:\n  steps:\n    - '
    const [step] = complete(value, 3, 7, [execCommand])
    expect(String(step.insertText)).toContain('command: ${2:["echo", "hello"]}\n        timeoutMs: ${3:60000}')
  })

  it('offers what works in a block, without what the account cannot use', () => {
    const management: WorkflowCommand = { ...execCommand, uses: 'rebroid.backup.create', needs: [] }
    const refused: WorkflowCommand = {
      ...management,
      uses: 'rebroid.backup.delete',
      unavailable: { reason: 'administrator', detail: '' }
    }
    const offered = [...commands, management, refused]
    const text = `apiVersion: rebroid.io/automation/v3
spec:
  steps:
    - id: on-machines
      type: machines
      machineType: android
      steps:
        - uses: a
    - `
    const labels = (line: number, column: number) => complete(text, line, column, offered).map(({ label }) => label)
    expect(labels(8, 18)).toEqual(['android.viewerCommand', 'android.swipe', 'ai.run'])
    const atTop = labels(9, 7)
    expect(atTop).toEqual(
      expect.arrayContaining(['rebroid.backup.create', 'Machines step', 'Always step', 'For each step'])
    )
    expect(atTop).not.toContain('android.swipe')
    expect(atTop).not.toContain('rebroid.backup.delete')
  })

  it('offers the settings of a block and their values', () => {
    const text = `spec:
  steps:
    - id: on-machines
      type: machines
      machineType: android
      whenBusy: s
      on`
    const schema = buildAutomationYamlSchema(commands)
    expect(complete(text, 6, 18, commands, schema).map(({ label }) => label)).toEqual(['skip'])
    expect(complete(text, 7, 9, commands, schema).map(({ label }) => label)).toEqual(['on', 'onMachineFailure'])
  })

  it('does not add a duplicate with block when one already exists', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - id: step-id
      uses: android.
      with:
        x1: 0`,
      4
    )
    const swipeSuggestion = suggestions.find(suggestion => suggestion.label === 'android.swipe')

    expect(swipeSuggestion?.insertText).toBe('android.swipe')
  })

  it('suggests command input enum values from the fallback schema path', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - id: wake-device
      uses: android.viewerCommand
      with:
        command: h`,
      6
    )

    expect(suggestions.map(suggestion => suggestion.label)).toEqual(['home'])
  })

  it('suggests command inputs on an unindented blank line after with', () => {
    const suggestions = completeAtEnd('spec:\n  steps:\n    - uses: android.viewerCommand\n      with:\n', 5)
    expect(suggestions).toEqual([expect.objectContaining({ label: 'command', insertText: '        command: ' })])
  })

  it('replaces the bare item marker for control-flow snippets', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - `,
      3
    )
    const conditionSuggestion = suggestions.find(suggestion => suggestion.label === 'Condition step')

    expect(String(conditionSuggestion?.insertText)).toContain(`- id: \${1:condition-step}
      type: condition`)
    expect(conditionSuggestion?.insertTextRules).toBe(5)
    expect(conditionSuggestion?.range).toMatchObject({ startColumn: 5, endColumn: 7 })
  })

  it('suggests tag skeletons inside metadata tag arrays', () => {
    const suggestions = completeAtEnd(
      `metadata:
  tags:
    - `,
      3
    )

    const tagSuggestion = suggestions.find(suggestion => suggestion.label === 'Tag')

    expect(String(tagSuggestion?.insertText)).toContain(`- name: \${1:tag}
      color: '\${2:#64748b}'`)
    expect(tagSuggestion?.insertTextRules).toBe(5)
  })
})

const complete = (
  value: string,
  lineNumber: number,
  column: number,
  offered: WorkflowCommand[] = commands,
  schema: Record<string, unknown> = {}
) => {
  const provider = createAutomationYamlCompletionProvider({ monaco, commands: offered, schema, t })
  const model = new TextModelStub(value)
  const readSource = vi.spyOn(model, 'getValue')
  const result = provider.provideCompletionItems(
    model as unknown as Monaco.editor.ITextModel,
    { lineNumber, column } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken
  )

  expect(readSource).toHaveBeenCalledTimes(1)
  if (!result || 'then' in result) throw new Error('Expected synchronous completion results.')
  return result.suggestions
}

const completeAtEnd = (value: string, lineNumber: number) => {
  const line = value.split('\n')[lineNumber - 1] ?? ''
  return complete(value, lineNumber, line.length + 1)
}
