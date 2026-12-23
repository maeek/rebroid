import { createTranslator } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { createAutomationYamlCompletionProvider } from './automation-yaml-completions'
import type { AutomationCommand } from '@/shared/contracts/automation'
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

  it('suggests the steps that work on the declared type', () => {
    const available = [...commands, { ...commands[0], uses: 'machine.start', needs: ['start' as const] }]
    const labels = (type: string, step: string) => {
      const value = `spec:\n  inputs:\n    - { key: machine, type: ${type}, required: true }\n  steps:\n    - ${step}`
      return complete(value, 5, value.split('\n')[4].length + 1, available).map(({ label }) => label)
    }
    expect(labels('virtual-machine', 'uses: ')).toEqual(['machine.start'])
    expect(labels('android', 'uses: ')).not.toContain('machine.start')
    expect(labels('virtual-machine', '')).toContain('machine.start')
    expect(labels('virtual-machine', '')).not.toContain('android.viewerCommand')
    expect(labels('nothing', 'uses: ')).toEqual(available.map(({ uses }) => uses))
  })

  it('suggests the states that the declared type can reach', () => {
    const wait: AutomationCommand = {
      ...commands[0],
      uses: 'machine.waitForState',
      needs: ['state'],
      inputSchema: {
        type: 'object',
        properties: { state: { type: 'string', enum: ['running', 'shut-off', 'guest-agent', 'healthy'] } }
      }
    }
    const states = (type: string) => {
      const value = `spec:
  inputs:
    - { key: machine, type: ${type}, required: true }
  steps:
    - uses: machine.waitForState
      with:
        state: `
      return complete(value, 7, value.split('\n')[6].length + 1, [wait]).map(({ label }) => label)
    }
    expect(states('docker')).toEqual(['running', 'shut-off', 'healthy'])
    expect(states('virtual-machine')).toEqual(['running', 'shut-off', 'guest-agent'])
    expect(states('nothing')).toHaveLength(4)
  })

  it('suggests every step while text in an older format has a broken alias', () => {
    const value = 'apiVersion: rebroid.io/automation/v2\nmetadata: { name: *bold* }\nspec:\n  steps:\n    - uses: '
    expect(complete(value, 5, value.split('\n')[4].length + 1, commands)).toHaveLength(commands.length)
  })

  it('suggests commands for a mapping uses property', () => {
    const suggestions = completeAtEnd('uses: android.', 1)

    expect(suggestions.map(suggestion => suggestion.label)).toEqual(['android.viewerCommand', 'android.swipe'])
  })

  it('suggests commands for an inline list item uses property', () => {
    const suggestions = completeAtEnd('- uses: android.', 1)

    expect(suggestions.map(suggestion => suggestion.label)).toEqual(['android.viewerCommand', 'android.swipe'])
  })

  it('adds required command inputs when completing a missing with block', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - id: step-id
      uses: android.`,
      4
    )
    const swipeSuggestion = suggestions.find(suggestion => suggestion.label === 'android.swipe')

    expect(String(swipeSuggestion?.insertText)).toContain(`android.swipe
      with:
        x1: \${1:0}
        y1: \${2:0}
        x2: \${3:0}
        y2: \${4:0}
        durationMs: \${5:300}`)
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

  it('suggests enum values inside nested array item inputs', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - id: ai
      uses: ai.run
      with:
        prompt: Inspect
        conversation:
          - role: a`,
      8
    )

    expect(suggestions.map(suggestion => suggestion.label)).toEqual(['assistant'])
  })

  it('suggests command inputs on an unindented blank line after with', () => {
    const suggestions = completeAtEnd('spec:\n  steps:\n    - uses: android.viewerCommand\n      with:\n', 5)
    expect(suggestions).toEqual([expect.objectContaining({ label: 'command', insertText: '        command: ' })])
  })

  it('suggests step skeletons after a bare item in a step array', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - `,
      3
    )

    expect(suggestions.map(suggestion => suggestion.label)).toEqual([
      'android.viewerCommand',
      'network.resetPolicy',
      'android.swipe',
      'ai.run',
      'Condition step',
      'Repeat step',
      'Go back step',
      'Switch step'
    ])
    expect(String(suggestions[0]?.insertText)).toContain('uses: android.viewerCommand')
    expect(suggestions[0]?.range).toMatchObject({ startColumn: 5, endColumn: 7 })
  })

  it('suggests step skeletons on nested blank items in condition branches', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - id: branch
      type: condition
      condition:
        groups:
          - conditions:
              - value:
                  source: runContext
                  key: targetDeviceId
                operator: exists
      then:
        - `,
      13
    )

    expect(suggestions.map(suggestion => suggestion.label)).toEqual([
      'android.viewerCommand',
      'network.resetPolicy',
      'android.swipe',
      'ai.run',
      'Condition step',
      'Repeat step',
      'Go back step',
      'Switch step'
    ])
    expect(suggestions[0]?.range).toMatchObject({ startColumn: 9, endColumn: 11 })
  })

  it('normalizes inline uses completion into a valid multiline action step body', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - uses: android.`,
      3
    )
    const viewerCommandSuggestion = suggestions.find(suggestion => suggestion.label === 'android.viewerCommand')

    expect(String(viewerCommandSuggestion?.insertText)).toContain(`android.viewerCommand
      with:
        command: \${1:back}`)
  })

  it('inserts command-specific step snippets with required inputs and correct indentation', () => {
    const suggestions = completeAtEnd(
      `spec:
  steps:
    - `,
      3
    )
    const swipeSuggestion = suggestions.find(suggestion => suggestion.label === 'android.swipe')

    expect(String(swipeSuggestion?.insertText)).toContain(`- id: \${1:step-id}
      uses: android.swipe
      with:
        x1: \${2:0}
        y1: \${3:0}
        x2: \${4:0}
        y2: \${5:0}
        durationMs: \${6:300}`)
    expect(swipeSuggestion?.insertTextRules).toBe(5)
    expect(swipeSuggestion?.range).toMatchObject({ startColumn: 5, endColumn: 7 })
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

const complete = (value: string, lineNumber: number, column: number, offered = commands) => {
  const provider = createAutomationYamlCompletionProvider({ monaco, commands: offered, schema: {}, t })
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
