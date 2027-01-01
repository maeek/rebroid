import { isMap, isScalar, isSeq, type ParsedNode } from 'yaml'
import { yamlKeyPathAt, yamlNodeAtPath, yamlPathAt, yamlValueOf } from './automation-yaml-ast-utils'
import {
  enumValues,
  isRecord,
  nearestUsesFromPath,
  offsetAt,
  propertiesOf,
  workflowContext,
  type JsonSchema
} from './automation-yaml-language-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type * as Monaco from 'monaco-editor'

/** What a schema says about a value, or null when it takes more than can be listed. */
export const allowedValues = (schema: JsonSchema): string[] | null => {
  if (Array.isArray(schema.enum)) return schema.enum.map(String)
  if ('const' in schema) return [String(schema.const)]
  return schema.type === 'null' ? ['null', '~'] : null
}

const fixedValues = new WeakMap<JsonSchema, [string, string][]>()

/** The properties that can have one value only. They tell the choices of a union apart, such as `uses` and `type`. */
const fixedValuesOf = (schema: JsonSchema) => {
  const known = fixedValues.get(schema)
  if (known) return known
  const found = Object.entries(propertiesOf(schema)).flatMap(([key, property]): [string, string][] => {
    const values = isRecord(property) ? allowedValues(property) : null
    return values?.length === 1 && property.type !== 'null' ? [[key, values[0]]] : []
  })
  fixedValues.set(schema, found)
  return found
}

const scalarTypes = new Set(['string', 'number', 'integer', 'boolean', 'null'])

const fits = (schema: JsonSchema, node: ParsedNode | null) => {
  if (!node) return true
  const isPlain = allowedValues(schema) !== null || scalarTypes.has(String(schema.type))
  if (isMap(node)) {
    if (isPlain || schema.type === 'array') return false
    return fixedValuesOf(schema).every(([key, value]) => {
      const written = node.get(key, true)
      return !isScalar(written) || written.value === null || String(written.value) === value
    })
  }
  if (isSeq(node)) return !isPlain && schema.type !== 'object'
  if (isScalar(node) && node.value !== null) return schema.type !== 'object' && schema.type !== 'array'
  return true
}

const definitionOf = (whole: JsonSchema, ref: string) => {
  const definitions = {
    ...(isRecord(whole.$defs) && whole.$defs),
    ...(isRecord(whole.definitions) && whole.definitions)
  }
  return definitions[ref.split('/').at(-1) ?? '']
}

/** Whether the text itself says which choice it is. */
const isNamed = (schema: JsonSchema, node: ParsedNode | null) =>
  fixedValuesOf(schema).some(([key, value]) => yamlValueOf(node, key) === value)

const choicesOf = (schema: unknown, whole: JsonSchema, node: ParsedNode | null): JsonSchema[] => {
  if (!isRecord(schema)) return []
  if (typeof schema.$ref === 'string') return choicesOf(definitionOf(whole, schema.$ref), whole, node)
  const choices = schema.anyOf ?? schema.oneOf
  if (Array.isArray(choices)) {
    const possible = choices.flatMap(choice => choicesOf(choice, whole, node))
    const named = possible.filter(choice => isNamed(choice, node))
    return named.length > 0 ? named : possible
  }
  return fits(schema, node) ? [schema] : []
}

/** The schemas that can apply at a path, which are several where the text does not yet say which choice it is. */
export const schemasAtPath = (
  whole: JsonSchema,
  root: ParsedNode | null,
  path: readonly (string | number)[]
): JsonSchema[] => {
  let node = root
  let current = choicesOf(whole, whole, node)
  for (const key of path) {
    node = yamlNodeAtPath(node, [key])
    const inside = current.flatMap(schema => (typeof key === 'number' ? schema.items : propertiesOf(schema)[key]) ?? [])
    current = inside.flatMap(schema => choicesOf(schema, whole, node))
  }
  return current
}

export const suggestedValues = (schemas: readonly JsonSchema[]) => [
  ...new Set(schemas.filter(({ doNotSuggest }) => doNotSuggest !== true).flatMap(enumValues))
]

/** What is known about the property with this name on a line: its own schemas, and those of the object it is in. */
export const schemasOfProperty = (
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  root: ParsedNode | null,
  propertyName: string,
  commands: ReadonlyMap<string, AutomationCommand>,
  schema: JsonSchema
): { parents: JsonSchema[]; own: JsonSchema[] } => {
  const column = model.getLineContent(position.lineNumber).indexOf(propertyName) + 1
  const nameOffset = offsetAt(model, { lineNumber: position.lineNumber, column })
  const path = yamlKeyPathAt(root, nameOffset) ?? [
    ...yamlPathAt(root, Math.max(0, offsetAt(model, position) - 1)),
    propertyName
  ]
  return schemasOfPath(model, position, root, path, commands, schema)
}

const nothingKnown = { parents: [], own: [] }

export const schemasOfPath = (
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  root: ParsedNode | null,
  path: Array<string | number>,
  commands: ReadonlyMap<string, AutomationCommand>,
  schema: JsonSchema
): { parents: JsonSchema[]; own: JsonSchema[] } => {
  const withIndex = path.lastIndexOf('with')
  if (withIndex === -1 || withIndex === path.length - 1)
    return { parents: schemasAtPath(schema, root, path.slice(0, -1)), own: schemasAtPath(schema, root, path) }

  const uses = nearestUsesFromPath(root, path.slice(0, withIndex)) ?? workflowContext(model, position)?.uses
  const inputSchema = commands.get(uses ?? '')?.inputSchema
  if (!inputSchema) return nothingKnown
  const input = yamlNodeAtPath(root, path.slice(0, withIndex + 1))
  const inputPath = path.slice(withIndex + 1)
  return {
    parents: schemasAtPath(inputSchema, input, inputPath.slice(0, -1)),
    own: schemasAtPath(inputSchema, input, inputPath)
  }
}
