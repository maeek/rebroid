import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { parseDocument, type ParsedNode } from 'yaml'
import { automationYamlCompletionContext, type AutomationYamlCompletionContext } from './automation-yaml-context'
import {
  enumValues,
  propertiesOf,
  schemaContextForCurrentProperty,
  schemaForCurrentProperty,
  workflowContext,
  type JsonSchema,
  yamlScalar
} from './automation-yaml-language-utils'
import { declaredMachineType } from './automation-yaml-machine'
import { commandStepSnippet, commandWithBlockSnippet } from './automation-yaml-snippets'
import type { AutomationYamlTranslator } from './automation-yaml-text'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type * as Monaco from 'monaco-editor'

export const createAutomationYamlCompletionProvider = ({
  monaco,
  commands,
  schema,
  t
}: {
  monaco: typeof Monaco
  /** Commands with labels and descriptions already in the active language. */
  commands: AutomationCommand[]
  schema: JsonSchema
  t: AutomationYamlTranslator
}): Monaco.languages.CompletionItemProvider => ({
  triggerCharacters: [':', ' ', '.', '-'],
  provideCompletionItems(model, position) {
    const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
    const document = parseDocument(model.getValue(), { prettyErrors: false })
    const root = document.contents
    const context = automationYamlCompletionContext(model, position, root)
    const range = completionRange(monaco, position, linePrefix)
    const type = declaredMachineType(document)
    const offered = commands.filter(({ needs }) => type === null || worksOnType(type, needs))
    const suggestions = [
      ...usesSuggestions(monaco, context, position, offered),
      ...stepSkeletonSuggestions(t, monaco, context, position, offered),
      ...tagSkeletonSuggestions(t, monaco, context, position),
      ...propertyValueSuggestions(monaco, model, position, root, linePrefix, range, commands, schema, type),
      ...propertyNameSuggestions(monaco, model, position, root, context, linePrefix, range, commands, schema)
    ]

    return { suggestions }
  }
})

const usesSuggestions = (
  monaco: typeof Monaco,
  context: AutomationYamlCompletionContext,
  position: Monaco.Position,
  commands: AutomationCommand[]
) => {
  if (context.kind !== 'uses-value') return []
  const range = new monaco.Range(position.lineNumber, context.replaceStartColumn, position.lineNumber, position.column)

  return commands
    .filter(command => command.uses.startsWith(context.query))
    .map(command => {
      const withBlock = context.hasWithBlock
        ? null
        : commandWithBlockSnippet({
            command,
            propertyIndent: context.propertyIndent,
            firstPlaceholderIndex: 1
          })

      return {
        label: command.uses,
        kind: monaco.languages.CompletionItemKind.EnumMember,
        detail: command.label,
        documentation: command.description,
        filterText: command.uses,
        insertText: withBlock ? [command.uses, ...withBlock].join('\n') : command.uses,
        insertTextRules: withBlock ? snippetInsertTextRules(monaco) : undefined,
        range
      }
    })
}

const stepSkeletonSuggestions = (
  t: AutomationYamlTranslator,
  monaco: typeof Monaco,
  context: AutomationYamlCompletionContext,
  position: Monaco.Position,
  commands: AutomationCommand[]
) => {
  if (context.kind !== 'step-list-item') return []

  const listIndent = context.listIndent
  const childIndent = ' '.repeat(listIndent + 2)
  const nestedItemIndent = ' '.repeat(listIndent + 4)
  const range = new monaco.Range(position.lineNumber, context.replaceStartColumn, position.lineNumber, position.column)
  const commandSuggestions = commands.map((command, index) => ({
    label: command.uses,
    kind: monaco.languages.CompletionItemKind.Snippet,
    detail: t('actionStepDetail', { label: command.label }),
    documentation: command.description,
    filterText: `${command.uses} ${command.label}`,
    insertText: commandStepSnippet({ command, listIndent }),
    insertTextRules: snippetInsertTextRules(monaco),
    sortText: `0-action-${String(index).padStart(4, '0')}-${command.uses}`,
    range
  }))

  return [
    ...commandSuggestions,
    {
      label: t('conditionStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('conditionStepDetail'),
      insertText: [
        '- id: ${1:condition-step}',
        `${childIndent}type: condition`,
        `${childIndent}condition:`,
        `${childIndent}  groups:`,
        `${childIndent}    - conditions:`,
        `${childIndent}        - value:`,
        `${childIndent}            source: runContext`,
        `${childIndent}            key: \${2:targetDeviceId}`,
        `${childIndent}          operator: exists`,
        `${childIndent}then:`,
        `${nestedItemIndent}- $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '1-condition-step',
      range
    },
    {
      label: t('repeatStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('repeatStepDetail'),
      insertText: [
        '- id: ${1:repeat-step}',
        `${childIndent}type: repeat`,
        `${childIndent}count: \${2:1}`,
        `${childIndent}maxIterations: \${3:10}`,
        `${childIndent}steps:`,
        `${nestedItemIndent}- $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '2-repeat-step',
      range
    },
    {
      label: t('refStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('refStepDetail'),
      insertText: [
        '- id: ${1:go-back}',
        `${childIndent}type: ref`,
        `${childIndent}target: \${2:earlier-step-id}`,
        `${childIndent}maxJumps: \${3:3}`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '2-ref-step',
      range
    },
    {
      label: t('switchStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('switchStepDetail'),
      insertText: [
        '- id: ${1:switch-step}',
        `${childIndent}type: switch`,
        `${childIndent}value:`,
        `${childIndent}  source: runContext`,
        `${childIndent}  key: \${2:targetProfileName}`,
        `${childIndent}cases:`,
        `${nestedItemIndent}- value: \${3:value}`,
        `${nestedItemIndent}  steps:`,
        `${nestedItemIndent}    - $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '3-switch-step',
      range
    }
  ]
}

const tagSkeletonSuggestions = (
  t: AutomationYamlTranslator,
  monaco: typeof Monaco,
  context: AutomationYamlCompletionContext,
  position: Monaco.Position
) => {
  if (context.kind !== 'tag-list-item') return []

  const childIndent = ' '.repeat(context.listIndent + 2)
  const range = new monaco.Range(position.lineNumber, context.replaceStartColumn, position.lineNumber, position.column)

  return [
    {
      label: t('tag'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('tagDetail'),
      insertText: ['- name: ${1:tag}', `${childIndent}color: '\${2:#64748b}'`].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '0-tag',
      range
    }
  ]
}

const propertyValueSuggestions = (
  monaco: typeof Monaco,
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  root: ParsedNode | null,
  linePrefix: string,
  range: Monaco.IRange,
  commands: AutomationCommand[],
  schema: JsonSchema,
  type: WorkflowMachineType | null
) => {
  const match = linePrefix.match(/^\s*(?:-\s*)?([\w-]+):\s*([\w.-]*)$/)
  if (!match) return []

  const propertyName = match[1] ?? ''
  if (propertyName === 'uses') return []

  const query = match[2] ?? ''
  const propertySchema = schemaForCurrentProperty(model, position, root, propertyName, commands, schema)
  const kind = type && machineTypeTargets[type]
  const uses = workflowContext(model, position)?.uses ?? ''
  const values = enumValues(propertySchema).filter(
    value => !kind || !waitsInVain(kind, { uses, with: { [propertyName]: value } })
  )

  return values
    .filter(value => value.startsWith(query))
    .map(value => ({
      label: value,
      kind: monaco.languages.CompletionItemKind.EnumMember,
      insertText: yamlScalar(value),
      range
    }))
}

const propertyNameSuggestions = (
  monaco: typeof Monaco,
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  root: ParsedNode | null,
  context: AutomationYamlCompletionContext,
  linePrefix: string,
  range: Monaco.IRange,
  commands: AutomationCommand[],
  schema: JsonSchema
) => {
  const match = linePrefix.match(/^(\s*)([\w-]*)$/)
  if (!match || context.kind === 'step-list-item') return []

  const query = match[2] ?? ''
  const schemaContext =
    context.kind === 'with-property' ? schemaContextForCurrentProperty(model, position, root, query, commands) : null
  const activeSchema =
    context.kind === 'with-property'
      ? (schemaContext?.parentSchema ?? commands.find(command => command.uses === context.uses)?.inputSchema)
      : schema
  const propertyNames =
    context.kind === 'with-property'
      ? orderedPropertyNames(
          commands.find(command => command.uses === context.uses)?.editor.inputFieldOrder ?? [],
          activeSchema
        )
      : Object.keys(propertiesOf(activeSchema))
  const indentPrefix = context.kind === 'with-property' && linePrefix.trim() === '' ? ' '.repeat(context.indent) : ''

  return propertyNames
    .filter(propertyName => propertyName.startsWith(query))
    .map(propertyName => ({
      label: propertyName,
      kind: monaco.languages.CompletionItemKind.Property,
      insertText: `${indentPrefix}${propertyName}: `,
      sortText: `5-${propertyName}`,
      range
    }))
}

const completionRange = (monaco: typeof Monaco, position: Monaco.Position, linePrefix: string) => {
  const match = linePrefix.match(/[\w.-]*$/)
  const tokenLength = match?.[0]?.length ?? 0
  return new monaco.Range(position.lineNumber, position.column - tokenLength, position.lineNumber, position.column)
}

const snippetInsertTextRules = (monaco: typeof Monaco) =>
  monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet |
  monaco.languages.CompletionItemInsertTextRule.KeepWhitespace

const orderedPropertyNames = (preferredOrder: string[], schema: unknown) => {
  const propertyNames = Object.keys(propertiesOf(schema))
  return [
    ...preferredOrder.filter(propertyName => propertyNames.includes(propertyName)),
    ...propertyNames.filter(propertyName => !preferredOrder.includes(propertyName))
  ]
}
