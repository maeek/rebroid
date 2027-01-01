import { managedKinds, type ManagedKind, type ManagementField } from '@rebroid/core/automation/management/action'
import 'server-only'
import { z } from 'zod'
import { bodyOf, paramsOf, schemaOf, takesNoBody, type JsonSchema, type NamedAction } from '../named-actions'
import { namedFields, pathResources, plainParams, type PathResource } from './resources'
import { isObject, mergeObjects, resolveIn, scalarType, shapeOf, type Resolve } from './schema-nodes'
import type { StepFieldFact } from '../operation'

/** A field of a step, and where the operation takes it. */
export type StepField = {
  name: string
  from: { in: 'path'; resource: PathResource } | { in: 'path'; param: string } | { in: 'query' | 'body'; key: string }
  facts: ManagementField
  /** What the editor and an assistant read about it. */
  schema: JsonSchema
  /** The fields of an object. */
  fields?: readonly StepField[]
}

/** Pages are read one after another, so that a step has the whole list. */
const pageFields = new Set(['page', 'pageSize'])

export const looksLikeId = /^(?:ids?|uuid)$|(?:Id|Ids|Uuid|Uuids)$/
export const looksSecret = /password|passphrase|secret|token|authorization|credential|apikey|privatekey/i

const isKind = (fact: StepFieldFact | undefined): fact is ManagedKind => managedKinds.some(kind => kind === fact)

const nameOf = (key: string, fact: StepFieldFact | undefined) => {
  // An object is never called an id.
  if (key === 'id' && isKind(fact)) return fact.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
  const named = namedFields[key]
  return named && named.fact === fact && named.field ? named.field : key
}

type Context = {
  resolve: Resolve
  facts: Readonly<Record<string, StepFieldFact>>
  /** What nobody said about a field. The spec lists it. */
  problems: string[]
}

const objectFields = (schema: JsonSchema, place: 'query' | 'body', path: string, context: Context): StepField[] =>
  Object.entries(schema.properties ?? {}).flatMap(([key, node]) => {
    const field = fieldOf(key, context.resolve(node), place, path + key, context)
    if (!field) return []
    const required = Boolean(schema.required?.includes(key)) && context.resolve(node).default === undefined
    return [required ? { ...field, facts: { ...field.facts, required: true as const } } : field]
  })

const fieldOf = (
  key: string,
  node: JsonSchema,
  place: 'query' | 'body',
  path: string,
  context: Context
): StepField | undefined => {
  const fact = context.facts[path] ?? namedFields[key]?.fact
  if (fact === 'left-out') return undefined
  if (!fact && looksLikeId.test(key)) context.problems.push(`${path} looks like an id. What does it name?`)
  if (!fact && looksSecret.test(key)) context.problems.push(`${path} looks like a secret. Is it one?`)
  const { branches, nullable } = shapeOf(node, context.resolve)
  const common = { name: nameOf(key, fact), from: { in: place, key } } as const
  const made = (facts: ManagementField, schema: JsonSchema = node, fields?: readonly StepField[]): StepField => ({
    ...common,
    facts: nullable ? { ...facts, nullable: true } : facts,
    schema,
    ...(fields && { fields })
  })
  const { description } = node
  if (isKind(fact)) {
    const many = branches[0]?.type === 'array'
    return made(
      { type: 'resource', kind: fact, ...(many && { many: true as const }) },
      { type: many ? 'array' : 'object', ...(description && { description }) }
    )
  }
  if (fact === 'secret') return made({ type: 'string', secret: true })
  if (fact === 'written') return made({ type: 'union' })
  const scalar = scalarType(branches)
  if (scalar) return made({ type: scalar })
  if (branches.every(isObject)) {
    const merged = mergeObjects(branches, context.resolve)
    const fields = objectFields(merged, place, `${path}.`, context)
    return made(
      { type: 'object', fields: Object.fromEntries(fields.map(({ name, facts }) => [name, facts])) },
      { ...schemaOfFields(fields), ...(description && { description }) },
      fields
    )
  }
  if (branches.length > 1) return made({ type: 'union' })
  const [{ type } = {} as JsonSchema] = branches
  if (type === 'array') return made({ type: 'list' })
  return made({ type: type === 'object' ? 'record' : 'union' })
}

const schemaOfFields = (fields: readonly StepField[]): JsonSchema => ({
  type: 'object',
  properties: Object.fromEntries(fields.map(({ name, schema }) => [name, schema])),
  required: fields.filter(({ facts }) => facts.required).map(({ name }) => name),
  additionalProperties: false
})

const isWithin = (path: string, start: string) => path === start || path.startsWith(`${start}/`)

const pathFields = ({ op }: NamedAction, problems: string[]): StepField[] => {
  const open = new Set(paramsOf(op))
  const fields: StepField[] = []
  const matching = pathResources
    .filter(({ path }) => isWithin(op.path, path))
    .toSorted((left, right) => right.path.length - left.path.length)
  for (const resource of matching) {
    if (!resource.params.every(param => open.has(param))) continue
    for (const param of resource.params) open.delete(param)
    fields.unshift({
      name: resource.field,
      from: { in: 'path', resource },
      facts: { type: 'resource', kind: resource.kind, required: true },
      schema: { type: 'object' }
    })
  }
  for (const param of open) {
    if (!plainParams.has(param)) problems.push(`The path param ${param} names nothing that is known.`)
    fields.push({
      name: param,
      from: { in: 'path', param },
      facts: { type: 'string', required: true },
      schema: { type: 'string' }
    })
  }
  return fields
}

/** The query of an operation. An address has only text, so what is read from it as yes or no is a boolean in a step. */
const queryOf = (query: z.ZodType): JsonSchema => {
  const written = schemaOf(query)
  const read = z.toJSONSchema(query, { target: 'draft-2020-12', io: 'output', unrepresentable: 'any' })
  const isSwitch = (key: string) => {
    const field = read.properties?.[key]
    return typeof field === 'object' && field.type === 'boolean'
  }
  return {
    ...written,
    properties: Object.fromEntries(
      Object.entries(written.properties ?? {}).map(([key, node]) => [
        key,
        typeof node === 'object' && isSwitch(key) ? { ...node, type: 'boolean' as const } : node
      ])
    )
  }
}

export type StepFields = { fields: readonly StepField[]; schema: JsonSchema; problems: readonly string[] }

/** The flat fields that a step has for the path, the body and the query of an operation. */
export const stepFieldsOf = (action: NamedAction): StepFields => {
  const { op, workflow } = action
  const facts = (workflow && 'fields' in workflow && workflow.fields) || {}
  const problems: string[] = []
  const inPath = pathFields(action, problems)
  const inName = new Set(
    inPath.flatMap(({ from }) => ('resource' in from && from.resource.body ? [from.resource.body] : []))
  )
  const whole = bodyOf(action)
  const body = whole && takesNoBody(action) ? { ...whole, required: [] } : whole
  const query = op.query && queryOf(op.query)
  if (body && !body.properties) problems.push('The body is not one object.')
  const fields = [
    ...inPath,
    ...(body
      ? objectFields(body, 'body', '', { resolve: resolveIn(body), facts, problems }).filter(
          ({ from }) => !('key' in from && inName.has(from.key))
        )
      : []),
    ...(query
      ? objectFields(query, 'query', '', { resolve: resolveIn(query), facts, problems }).filter(
          ({ name }) => !pageFields.has(name)
        )
      : [])
  ]
  const names = fields.map(({ name }) => name)
  for (const name of new Set(names.filter((other, at) => names.indexOf(other) !== at)))
    problems.push(`Two fields are called ${name}.`)
  const $defs = { ...query?.$defs, ...body?.$defs }
  return {
    fields,
    schema: { ...schemaOfFields(fields), ...(Object.keys($defs).length > 0 && { $defs }) },
    problems
  }
}
