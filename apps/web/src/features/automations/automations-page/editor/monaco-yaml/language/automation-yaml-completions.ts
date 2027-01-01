import {
  machineTypeTargets,
  workflowMachineTypes,
  worksOnType,
  type WorkflowMachineType
} from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { parseDocument, type ParsedNode } from 'yaml'
import { yamlKeyPathAt, yamlPathAt } from './automation-yaml-ast-utils'
import { automationYamlCompletionContext, type AutomationYamlCompletionContext } from './automation-yaml-context'
import {
  indentation,
  offsetAt,
  propertiesOf,
  workflowContext,
  type JsonSchema,
  yamlScalar
} from './automation-yaml-language-utils'
import { declaredMachineType, machineTypeAt } from './automation-yaml-machine'
import { schemasAtPath, schemasOfPath, schemasOfProperty, suggestedValues } from './automation-yaml-schema-path'
import { commandStepSnippet, commandWithBlockSnippet } from './automation-yaml-snippets'
import type { AutomationYamlTranslator } from './automation-yaml-text'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type * as Monaco from 'monaco-editor'

export const createAutomationYamlCompletionProvider = ({
  monaco,
  commands,
  schema,
  t
}: {
  monaco: typeof Monaco
  /** Commands with labels and descriptions already in the active language. */
  commands: WorkflowCommand[]
  schema: JsonSchema
  t: AutomationYamlTranslator
}): Monaco.languages.CompletionItemProvider => {
  const commandByUses = new Map(commands.map(command => [command.uses, command]))
  // What the account cannot use is known to the text, but not offered.
  const usable = commands.filter(({ unavailable }) => !unavailable)
  return {
    triggerCharacters: [':', ' ', '.', '-'],
    provideCompletionItems(model, position) {
      const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
      const document = parseDocument(model.getValue(), { prettyErrors: false })
      const root = document.contents
      const context = automationYamlCompletionContext(model, position, root)
      const range = completionRange(monaco, position, linePrefix)
      const path = yamlPathAt(root, offsetAt(model, position))
      // The step that is being written has no list of its own yet, so the last list around it is the one it is in.
      const type = machineTypeAt(root, path, declaredMachineType(document))
      const offered = usable.filter(({ needs }) =>
        type === 'none' ? needs.length === 0 : type === null || worksOnType(type, needs)
      )
      const place = { model, position, root, commandByUses, schema }
      return {
        suggestions: [
          ...usesSuggestions(monaco, context, position, offered),
          ...stepSkeletonSuggestions(t, monaco, context, position, offered),
          ...tagSkeletonSuggestions(t, monaco, context, position),
          ...propertyValueSuggestions(monaco, place, linePrefix, range, type === 'none' ? null : type),
          ...propertyNameSuggestions(monaco, place, context, linePrefix, range)
        ]
      }
    }
  }
}

type Place = {
  model: Monaco.editor.ITextModel
  position: Monaco.Position
  root: ParsedNode | null
  commandByUses: ReadonlyMap<string, AutomationCommand>
  schema: JsonSchema
}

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
        `${childIndent}            key: \${2:run.date}`,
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
      label: t('forEachStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('forEachStepDetail'),
      insertText: [
        '- id: ${1:for-each-step}',
        `${childIndent}type: repeat`,
        `${childIndent}forEach:`,
        `${childIndent}  items: \${2:[first, second]}`,
        `${childIndent}maxIterations: \${3:100}`,
        `${childIndent}steps:`,
        `${nestedItemIndent}- $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '2-for-each-step',
      range
    },
    {
      label: t('machinesStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('machinesStepDetail'),
      insertText: [
        '- id: ${1:on-machines}',
        `${childIndent}type: machines`,
        `${childIndent}machineType: \${2|${workflowMachineTypes.join(',')}|}`,
        `${childIndent}on:`,
        `${childIndent}  source: stepOutput`,
        `${childIndent}  stepId: \${3:earlier-step-id}`,
        `${childIndent}  outputKey: \${4:machine}`,
        `${childIndent}steps:`,
        `${nestedItemIndent}- $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '4-machines-step',
      range
    },
    {
      label: t('alwaysStep'),
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: t('alwaysStepDetail'),
      insertText: [
        '- id: ${1:at-the-end}',
        `${childIndent}type: always`,
        `${childIndent}steps:`,
        `${nestedItemIndent}- $0`
      ].join('\n'),
      insertTextRules: snippetInsertTextRules(monaco),
      sortText: '5-always-step',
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
        `${childIndent}  key: \${2:trigger}`,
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
  { model, position, root, commandByUses, schema }: Place,
  linePrefix: string,
  range: Monaco.IRange,
  type: WorkflowMachineType | null
) => {
  const match = linePrefix.match(/^\s*(?:-\s*)?([\w-]+):\s*([\w.-]*)$/)
  if (!match) return []

  const propertyName = match[1] ?? ''
  if (propertyName === 'uses') return []

  const query = match[2] ?? ''
  const { own } = schemasOfProperty(model, position, root, propertyName, commandByUses, schema)
  const kind = type && machineTypeTargets[type]
  const uses = workflowContext(model, position)?.uses ?? ''
  const values = suggestedValues(own).filter(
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
  place: Place,
  context: AutomationYamlCompletionContext,
  linePrefix: string,
  range: Monaco.IRange
) => {
  const match = linePrefix.match(/^(\s*)([\w-]*)$/)
  if (!match || context.kind === 'step-list-item') return []

  const query = match[2] ?? ''
  const isInput = context.kind === 'with-property'
  const indentPrefix = isInput && linePrefix.trim() === '' ? ' '.repeat(context.indent) : ''
  const propertyNames = isInput ? inputNames(place, context.uses, context.indent) : blockNames(place, linePrefix)

  return [...new Set(propertyNames)]
    .filter(propertyName => propertyName.startsWith(query))
    .map(propertyName => ({
      label: propertyName,
      kind: monaco.languages.CompletionItemKind.Property,
      insertText: `${indentPrefix}${propertyName}: `,
      sortText: `5-${propertyName}`,
      range
    }))
}

/** The object that a new line at an indent belongs to: that of the line before it at the same indent, or the one above. */
const objectPathAt = ({ model, position, root }: Place, indent: number) => {
  for (let lineNumber = position.lineNumber - 1; lineNumber >= 1; lineNumber -= 1) {
    const line = model.getLineContent(lineNumber)
    const name = line.match(/^(\s*(?:-\s*)?)[\w$-]+:/)
    const column = name?.[1]?.length ?? indentation(line)
    if (!line.trim() || column > indent) continue
    const path = name && yamlKeyPathAt(root, offsetAt(model, { lineNumber, column: column + 1 }))
    if (!path) return null
    return column === indent ? path.slice(0, -1) : path
  }
  return []
}

const inputNames = (place: Place, uses: string, indent: number) => {
  const command = place.commandByUses.get(uses)
  const path = objectPathAt(place, indent)
  const found = path?.includes('with')
    ? schemasOfPath(place.model, place.position, place.root, [...path, ''], place.commandByUses, place.schema).parents
    : []
  const schemas = found.length > 0 ? found : [command?.inputSchema]
  return schemas.flatMap(schema => orderedPropertyNames(command?.editor.inputFieldOrder ?? [], schema))
}

const blockNames = (place: Place, linePrefix: string) => {
  const path = objectPathAt(place, indentation(linePrefix))
  return path ? schemasAtPath(place.schema, place.root, path).flatMap(schema => Object.keys(propertiesOf(schema))) : []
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
