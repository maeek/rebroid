import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { parseDocument } from 'yaml'
import { yamlKeyPathAt } from './automation-yaml-ast-utils'
import {
  allowsAdditionalProperties,
  indentation,
  isRecord,
  propertiesOf,
  requiredPropertiesOf,
  workflowContext,
  type JsonSchema
} from './automation-yaml-language-utils'
import {
  declaredMachineType,
  isOlderFormat,
  machineInputNodes,
  machineRuleBreaks,
  machineTypeAt
} from './automation-yaml-machine'
import { allowedValues, schemasOfProperty } from './automation-yaml-schema-path'
import type { AutomationYamlTranslator } from './automation-yaml-text'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type * as Monaco from 'monaco-editor'

export const validateAutomationYamlModel = ({
  monaco,
  model,
  commands,
  schema,
  t,
  typeName
}: {
  monaco: typeof Monaco
  model: Monaco.editor.ITextModel
  commands: AutomationCommand[]
  schema: JsonSchema
  t: AutomationYamlTranslator
  /** The name of a type of machine in the active language. */
  typeName: (type: WorkflowMachineType) => string
}): Monaco.editor.IMarkerData[] => {
  const markers: Monaco.editor.IMarkerData[] = []
  const parsed = parseDocument(model.getValue(), { prettyErrors: false })
  for (const error of parsed.errors) markers.push(yamlParseMarker(t, monaco, model, error))
  const older = isOlderFormat(parsed)
  // The blocks of an older format have other fields.
  const known = older ? {} : schema
  const declaredType = declaredMachineType(parsed)
  const commandByUses = new Map(commands.map(command => [command.uses, command]))
  /** The type of machine at a name on a line. */
  const typeAt = (lineNumber: number, column: number) => {
    if (!parsed.contents) return declaredType
    const offset = model.getOffsetAt(new monaco.Position(lineNumber, column + 1))
    return machineTypeAt(parsed.contents, yamlKeyPathAt(parsed.contents, offset) ?? [], declaredType)
  }
  for (const input of machineInputNodes(parsed))
    for (const [start, end] of machineRuleBreaks(input)) {
      const from = model.getPositionAt(start)
      const to = model.getPositionAt(end)
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        message: t('machineRules'),
        startLineNumber: from.lineNumber,
        endLineNumber: to.lineNumber,
        startColumn: from.column,
        endColumn: to.column
      })
    }

  for (let lineNumber = 1; lineNumber <= model.getLineCount(); lineNumber += 1) {
    const line = model.getLineContent(lineNumber)
    const usesMatch = line.match(/^(\s*(?:-\s*)?uses:\s*)([^\s#]*)/)
    if (usesMatch) {
      const uses = usesMatch[2] ?? ''
      const startOffset = usesMatch[1]?.length ?? 0
      const command = commandByUses.get(older ? currentStepName(uses) : uses)
      const stepMarker = (message: string) => ({
        severity: monaco.MarkerSeverity.Error,
        message,
        startLineNumber: lineNumber,
        endLineNumber: lineNumber,
        startColumn: startOffset + 1,
        endColumn: startOffset + Math.max(uses.length, 1) + 1
      })
      if (!command) {
        markers.push(stepMarker(t('unknownStep', { step: uses })))
      } else if (command.needs.length > 0) {
        const type = typeAt(lineNumber, line.indexOf('uses'))
        if (type === 'none') markers.push(stepMarker(t('needsMachine')))
        else if (type !== null && !worksOnType(type, command.needs))
          markers.push(stepMarker(t('wrongType', { type: typeName(type) })))
      }
      continue
    }

    const withMatch = line.match(/^(\s*)with:\s*(?:#.*)?$/)
    if (withMatch) {
      markers.push(
        ...missingRequiredPropertyMarkers({
          t,
          monaco,
          model,
          commandByUses,
          lineNumber,
          withIndent: withMatch[1]?.length ?? 0,
          lineLength: line.length
        })
      )
      continue
    }

    const propertyMatch = line.match(/^(\s*)(?:-\s*)?([\w-]+)(:\s*)([^\s#]*)/)
    if (!propertyMatch) continue

    const propertyName = propertyMatch[2] ?? ''
    if (older && propertyMatch[1] === '' && ['apiVersion', 'kind'].includes(propertyName)) {
      if (propertyName === 'apiVersion')
        markers.push({
          severity: monaco.MarkerSeverity.Info,
          message: t('olderFormat'),
          startLineNumber: lineNumber,
          endLineNumber: lineNumber,
          startColumn: 1,
          endColumn: line.length + 1
        })
      continue
    }
    const rawValue = propertyMatch[4] ?? ''
    const propertyStartOffset = line.indexOf(propertyName)
    const position = new monaco.Position(lineNumber, line.length + 1)
    const { parents, own } = schemasOfProperty(model, position, parsed.contents, propertyName, commandByUses, known)

    if (
      parents.length > 0 &&
      parents.every(parent => !allowsAdditionalProperties(parent) && !(propertyName in propertiesOf(parent)))
    ) {
      markers.push(unknownPropertyMarker(t, monaco, lineNumber, propertyStartOffset, propertyName))
      continue
    }

    const choices = own.map(allowedValues)
    if (choices.length === 0 || choices.includes(null)) continue
    const values = [...new Set(choices.flatMap(choice => choice ?? []))]
    const value = rawValue.replace(/^['"]|['"]$/g, '')
    const valueOffset = line.indexOf(rawValue, propertyStartOffset + propertyName.length)
    if (!values.includes(value)) {
      markers.push(enumMarker(t, monaco, lineNumber, valueOffset, rawValue, values))
      continue
    }
    const uses = workflowContext(model, position)?.uses
    const type = uses ? typeAt(lineNumber, propertyStartOffset) : null
    if (
      uses &&
      type !== null &&
      type !== 'none' &&
      waitsInVain(machineTypeTargets[type], { uses, with: { [propertyName]: value } })
    )
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        message: t('wrongState', { type: typeName(type) }),
        startLineNumber: lineNumber,
        endLineNumber: lineNumber,
        startColumn: valueOffset + 1,
        endColumn: valueOffset + 1 + rawValue.length
      })
  }

  return markers
}

const missingRequiredPropertyMarkers = ({
  t,
  monaco,
  model,
  commandByUses,
  lineNumber,
  withIndent,
  lineLength
}: {
  t: AutomationYamlTranslator
  monaco: typeof Monaco
  model: Monaco.editor.ITextModel
  commandByUses: ReadonlyMap<string, AutomationCommand>
  lineNumber: number
  withIndent: number
  lineLength: number
}) => {
  const contextLineNumber = Math.min(lineNumber + 1, model.getLineCount())
  const context = workflowContext(model, new monaco.Position(contextLineNumber, withIndent + 3))
  const inputSchema = commandByUses.get(context?.uses ?? '')?.inputSchema
  const requiredProperties = requiredPropertiesOf(inputSchema)
  if (requiredProperties.length === 0) return []

  const presentProperties = new Set<string>()
  for (let childLineNumber = lineNumber + 1; childLineNumber <= model.getLineCount(); childLineNumber += 1) {
    const childLine = model.getLineContent(childLineNumber)
    if (!childLine.trim()) continue
    if (indentation(childLine) <= withIndent) break
    const propertyMatch = childLine.match(/^\s*([\w-]+):/)
    if (propertyMatch?.[1]) presentProperties.add(propertyMatch[1])
  }

  return requiredProperties
    .filter(property => !presentProperties.has(property))
    .map(property => ({
      severity: monaco.MarkerSeverity.Error,
      message: t('missingProperty', { property }),
      startLineNumber: lineNumber,
      endLineNumber: lineNumber,
      startColumn: Math.max(lineLength - 'with'.length, 0) + 1,
      endColumn: lineLength + 1
    }))
}

const enumMarker = (
  t: AutomationYamlTranslator,
  monaco: typeof Monaco,
  lineNumber: number,
  startOffset: number,
  value: string,
  values: string[]
): Monaco.editor.IMarkerData => ({
  severity: monaco.MarkerSeverity.Error,
  message: t('expectedOneOf', { values: values.join(', ') }),
  startLineNumber: lineNumber,
  endLineNumber: lineNumber,
  startColumn: startOffset + 1,
  endColumn: startOffset + Math.max(value.length, 1) + 1
})

const unknownPropertyMarker = (
  t: AutomationYamlTranslator,
  monaco: typeof Monaco,
  lineNumber: number,
  startOffset: number,
  propertyName: string
): Monaco.editor.IMarkerData => ({
  severity: monaco.MarkerSeverity.Error,
  message: t('unknownProperty', { property: propertyName }),
  startLineNumber: lineNumber,
  endLineNumber: lineNumber,
  startColumn: startOffset + 1,
  endColumn: startOffset + propertyName.length + 1
})

const yamlParseMarker = (
  t: AutomationYamlTranslator,
  monaco: typeof Monaco,
  model: Monaco.editor.ITextModel,
  error: unknown
): Monaco.editor.IMarkerData => {
  const linePositions = isRecord(error) && Array.isArray(error.linePos) ? (error.linePos as unknown[]) : []
  const linePosition = linePositions[0] ?? null
  const lineNumber =
    isRecord(linePosition) && typeof linePosition.line === 'number'
      ? Math.min(Math.max(linePosition.line, 1), model.getLineCount())
      : 1
  const column = isRecord(linePosition) && typeof linePosition.col === 'number' ? Math.max(linePosition.col, 1) : 1
  const message = isRecord(error) && typeof error.message === 'string' ? error.message : t('invalidSyntax')

  return {
    severity: monaco.MarkerSeverity.Error,
    message,
    startLineNumber: lineNumber,
    endLineNumber: lineNumber,
    startColumn: column,
    endColumn: Math.max(column + 1, model.getLineMaxColumn(lineNumber))
  }
}
