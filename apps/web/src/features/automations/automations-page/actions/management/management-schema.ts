import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { ManagementAction, ManagementField } from '@rebroid/core/automation/management/action'

export type Schema = Readonly<Record<string, unknown>>
export type Values = Readonly<Record<string, unknown>>
export type Path = readonly string[]

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The values but for some. */
export const without = (values: Values, ...keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)))

const isNull = (schema: unknown) => isRecord(schema) && schema.type === 'null'

const variantsOf = (schema: Schema) => {
  const variants = schema.anyOf ?? schema.oneOf
  return Array.isArray(variants) ? variants.filter(isRecord) : []
}

/** Follows a reference and takes the null out of a choice, so that a schema says what a value is. */
export const plainSchema = (schema: unknown, root: Schema): Schema => {
  if (!isRecord(schema)) return {}
  const { $ref, ...own } = schema
  if (typeof $ref === 'string') {
    const defs = isRecord(root.$defs) ? root.$defs : {}
    return { ...plainSchema(defs[$ref.split('/').at(-1) ?? ''], root), ...own }
  }
  const variants = variantsOf(schema)
  const others = variants.filter(variant => !isNull(variant))
  if (others.length !== 1 || others.length === variants.length) return schema
  return { ...plainSchema(others[0], root), ...without(own, 'anyOf', 'oneOf') }
}

export const acceptsNull = (schema: unknown) => isRecord(schema) && variantsOf(schema).some(isNull)

export const propertiesOf = (schema: Schema): Schema => (isRecord(schema.properties) ? schema.properties : {})
export const requiredOf = (schema: Schema): readonly unknown[] =>
  Array.isArray(schema.required) ? schema.required : []

/** A choice as text. Anything else than one is no word. */
export const wordOf = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined

/** The words that a value is one of, if it is a choice. */
export const choicesOf = (schema: Schema): (string | number)[] | undefined =>
  Array.isArray(schema.enum) && schema.enum.every(choice => typeof choice === 'string' || typeof choice === 'number')
    ? schema.enum
    : undefined

/** The engine does this step itself, so no list of actions describes its fields. */
const workflowRunFields: ManagementAction['fields'] = {
  workflow: { type: 'resource', kind: 'workflow', required: true },
  machine: { type: 'union' },
  inputs: { type: 'record' }
}

export const fieldsOf = (
  command: Pick<WorkflowCommand, 'uses' | 'management'>
): ManagementAction['fields'] | undefined =>
  command.management?.fields ?? (command.uses === workflowRunUses ? workflowRunFields : undefined)

/** A field of the form, or an object with fields of its own. */
export type FieldNode = {
  path: Path
  field: ManagementField
  schema: Schema
  required: boolean
  children?: FieldNode[]
}

const nodesOf = (
  fields: ManagementAction['fields'],
  schema: Schema,
  root: Schema,
  parent: Path,
  order: readonly string[] = []
): FieldNode[] => {
  const properties = propertiesOf(schema)
  const keys = Object.keys(fields)
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length)
  return keys
    .toSorted((left, right) => rank(left) - rank(right) || keys.indexOf(left) - keys.indexOf(right))
    .map(key => {
      const field = fields[key]
      const path = [...parent, key]
      const own = plainSchema(properties[key], root)
      return {
        path,
        field,
        schema: own,
        required: field.required === true,
        ...(field.type === 'object' && { children: nodesOf(field.fields, own, root, path) })
      }
    })
}

/** What the form of a step has to ask for, in the order of the step. */
export const formOf = (command: WorkflowCommand): FieldNode[] =>
  nodesOf(fieldsOf(command) ?? {}, command.inputSchema, command.inputSchema, [], command.editor.inputFieldOrder)

export const leavesOf = (nodes: readonly FieldNode[]): FieldNode[] =>
  nodes.flatMap(node => (node.children ? leavesOf(node.children) : [node]))

export const valueAt = (values: unknown, path: Path): unknown =>
  path.reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), values)

/** The values with another one at a path. Undefined takes the field out, and the objects that it leaves empty too. */
export const withValue = (values: Values, [key, ...rest]: Path, next: unknown): Record<string, unknown> => {
  const inner = rest.length > 0 ? withValue(isRecord(values[key]) ? values[key] : {}, rest, next) : next
  const isEmpty = inner === undefined || (rest.length > 0 && isRecord(inner) && Object.keys(inner).length === 0)
  if (!isEmpty) return { ...values, [key]: inner }
  return without(values, key)
}

/** A value for a new entry of a list: what has to be there, empty. */
export const blankOf = (schema: Schema, root: Schema): unknown => {
  if (schema.default !== undefined) return schema.default
  const choices = choicesOf(schema)
  if (choices) return choices[0]
  switch (schema.type) {
    case 'object': {
      const properties = propertiesOf(schema)
      return Object.fromEntries(
        Object.entries(properties)
          .filter(([key]) => requiredOf(schema).includes(key))
          .flatMap(([key, property]) => {
            const value = acceptsNull(property) ? null : blankOf(plainSchema(property, root), root)
            return value === undefined ? [] : [[key, value]]
          })
      )
    }
    case 'array':
      return []
    case 'boolean':
      return false
    case 'string':
      return ''
    default:
      return undefined
  }
}

/** Steps that change something leave alone what they do not mention. Others use a default for it. */
export const leavesAlone = (uses: string) => /\.(?:update|edit|set|configure)[A-Z]?[A-Za-z]*$/.test(uses)
