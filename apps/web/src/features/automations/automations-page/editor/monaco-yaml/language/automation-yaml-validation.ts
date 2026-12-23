import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { isMap, parseDocument } from 'yaml'
import {
  allowsAdditionalProperties,
  enumValues,
  indentation,
  isRecord,
  propertiesOf,
  requiredPropertiesOf,
  schemaContextForCurrentProperty,
  workflowContext,
  type JsonSchema
} from './automation-yaml-language-utils'
import { declaredMachineType, isOlderFormat, machineInputNodes, machineRuleBreaks } from './automation-yaml-machine'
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
  const type = declaredMachineType(parsed)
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
      const command = commands.find(item => item.uses === (older ? currentStepName(uses) : uses))
      if (!command) {
        markers.push(
          enumMarker(
            t,
            monaco,
            lineNumber,
            startOffset,
            uses,
            commands.map(item => item.uses)
          )
        )
      } else if (type !== null && !worksOnType(type, command.needs)) {
        markers.push({
          severity: monaco.MarkerSeverity.Error,
          message: t('wrongType', { type: typeName(type) }),
          startLineNumber: lineNumber,
          endLineNumber: lineNumber,
          startColumn: startOffset + 1,
          endColumn: startOffset + uses.length + 1
        })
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
          commands,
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
    const schemaContext = schemaContextForCurrentProperty(model, position, parsed.contents, propertyName, commands)

    if (
      schemaContext?.parentSchema &&
      !allowsAdditionalProperties(schemaContext.parentSchema) &&
      !(propertyName in propertiesOf(schemaContext.parentSchema))
    ) {
      markers.push(unknownPropertyMarker(t, monaco, lineNumber, propertyStartOffset, propertyName))
      continue
    }

    const propertySchema = schemaContext?.propertySchema ?? propertiesOf(schema)[propertyName]
    const values = enumValues(propertySchema)
    const value = rawValue.replace(/^['"]|['"]$/g, '')
    const standaloneValue = schemaContext ? undefined : parsed.get(propertyName, true)
    const inputBinding = schemaContext?.inputBinding || (isMap(standaloneValue) && standaloneValue.has('$ref'))
    const uses = workflowContext(model, position)?.uses ?? ''
    if (
      type !== null &&
      values.includes(value) &&
      waitsInVain(machineTypeTargets[type], { uses, with: { [propertyName]: value } })
    ) {
      const startColumn = line.indexOf(rawValue, propertyStartOffset + propertyName.length) + 1
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        message: t('wrongState', { type: typeName(type) }),
        startLineNumber: lineNumber,
        endLineNumber: lineNumber,
        startColumn,
        endColumn: startColumn + rawValue.length
      })
    }
    if (values.length > 0 && !inputBinding && !values.includes(value)) {
      markers.push(
        enumMarker(
          t,
          monaco,
          lineNumber,
          line.indexOf(rawValue, propertyStartOffset + propertyName.length),
          rawValue,
          values
        )
      )
    }
  }

  return markers
}

const missingRequiredPropertyMarkers = ({
  t,
  monaco,
  model,
  commands,
  lineNumber,
  withIndent,
  lineLength
}: {
  t: AutomationYamlTranslator
  monaco: typeof Monaco
  model: Monaco.editor.ITextModel
  commands: AutomationCommand[]
  lineNumber: number
  withIndent: number
  lineLength: number
}) => {
  const contextLineNumber = Math.min(lineNumber + 1, model.getLineCount())
  const context = workflowContext(model, new monaco.Position(contextLineNumber, withIndent + 3))
  const inputSchema = commands.find(command => command.uses === context?.uses)?.inputSchema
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
