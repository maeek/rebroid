import type { JsonSchema } from '../named-actions'
import type { z } from 'zod'

type Node = z.core.JSONSchema._JSONSchema

const isSchema = (node: unknown): node is JsonSchema =>
  typeof node === 'object' && node !== null && !Array.isArray(node)

/** Follows the references of a schema within the whole that it is a part of. */
export const resolveIn =
  (root: JsonSchema) =>
  (node: Node | undefined): JsonSchema => {
    if (!isSchema(node)) return {}
    if (!node.$ref) return node
    const { $ref, ...own } = node
    const target = root.$defs?.[$ref.split('/').at(-1) ?? '']
    return isSchema(target) ? { ...target, ...own } : own
  }

export type Resolve = ReturnType<typeof resolveIn>

export type Shape = { branches: JsonSchema[]; nullable: boolean }

/** The forms that a value can have besides null, also those of a union in a union. */
export const shapeOf = (node: JsonSchema, resolve: Resolve): Shape => {
  const branches = node.oneOf ?? node.anyOf
  if (!branches) {
    const types = Array.isArray(node.type) ? (node.type as string[]) : undefined
    if (!types) return { branches: [node], nullable: false }
    const [type] = types.filter(name => name !== 'null')
    return { branches: [{ ...node, type: type as JsonSchema['type'] }], nullable: types.includes('null') }
  }
  const shapes = branches.map(branch => resolve(branch)).filter(branch => branch.type !== 'null')
  const inner = shapes.map(branch => shapeOf(branch, resolve))
  return {
    branches: inner.flatMap(({ branches: found }) => found),
    nullable: shapes.length < branches.length || inner.some(({ nullable }) => nullable)
  }
}

export const isObject = ({ type, properties }: JsonSchema) => type === 'object' && properties !== undefined

const valuesOf = ({ const: only, enum: some }: JsonSchema) => some ?? (only === undefined ? undefined : [only])

/** One object that takes what any of several does. A field is required when all of them require it. */
export const mergeObjects = (objects: readonly JsonSchema[], resolve: Resolve): JsonSchema => {
  const [first, ...others] = objects
  if (others.length === 0) return first
  const properties = new Map<string, JsonSchema>()
  for (const object of objects)
    for (const [name, node] of Object.entries(object.properties ?? {})) {
      const field = resolve(node)
      const known = properties.get(name)
      const values = known && [valuesOf(known), valuesOf(field)]
      // What tells the objects apart, such as `type`, is a choice of theirs.
      properties.set(
        name,
        values?.[0] && values[1]
          ? { type: field.type, enum: [...new Set([...values[0], ...values[1]])] as JsonSchema['enum'] }
          : (known ?? field)
      )
    }
  return {
    type: 'object',
    properties: Object.fromEntries(properties),
    required: [...properties.keys()].filter(name => objects.every(({ required }) => required?.includes(name)))
  }
}

/** The plain type of a value, when all of its forms share one. */
export const scalarType = (branches: readonly JsonSchema[]) => {
  const types = new Set(
    branches.map(({ type, const: only, enum: some }) => {
      const named = type ?? typeof (only ?? some?.[0])
      return named === 'integer' ? 'number' : named
    })
  )
  const [type] = types
  return types.size === 1 && (type === 'string' || type === 'number' || type === 'boolean') ? type : undefined
}
