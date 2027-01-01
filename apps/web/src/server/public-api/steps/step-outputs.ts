import { managedKindTargets, type ManagedKind, type ManagedRef } from '@rebroid/core/automation/management/action'
import 'server-only'
import { z } from 'zod'
import { paramsOf, type JsonSchema, type NamedAction } from '../named-actions'
import { labelOf } from './labels'
import { pathResources, refOfEntry } from './resources'
import { isObject, mergeObjects, resolveIn, scalarType, shapeOf, type Resolve } from './schema-nodes'
import type { WorkflowFacet } from '../operation'
import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition'

type Output = AutomationCommandOutputMetadata
type StepFacts = Exclude<WorkflowFacet, { not: string }>

/** What an answer that is a list itself is called. */
export const listKey = 'items'
/** What the machine is called that an answer names in `target`. */
const machineKey = 'machine'

const pageFacts = new Set(['page', 'pageSize'])
const deepest = 3

export const stepFactsOf = ({ workflow }: NamedAction): StepFacts => (workflow && !('not' in workflow) ? workflow : {})

const listFields = ['items', 'events'] as const

/** What the entries are of a list that is read at the path above the objects themselves. */
const kindOfListAt = (path: string) =>
  pathResources.find(resource => !resource.body && resource.path.replace(/(?:\/\{\w+\})+$/, '') === path)?.kind

/** What the lists in an answer hold, by their path. */
export const listKindsOf = (action: NamedAction): Readonly<Record<string, ManagedKind>> => {
  const { op } = action
  const kind = op.method === 'GET' ? kindOfListAt(op.path) : undefined
  return {
    ...(kind && { items: kind }),
    ...stepFactsOf(action).lists
  }
}

/** What an action creates, from what removes it again or from where it was made. */
export const createdKindOf = (
  action: NamedAction,
  byName: ReadonlyMap<string, NamedAction>
): ManagedKind | undefined => {
  const { creates } = stepFactsOf(action)
  if (!creates) return undefined
  if (creates.kind) return creates.kind
  const undo = creates.undo && byName.get(creates.undo.uses.slice('rebroid.'.length))
  const params = undo && paramsOf(undo.op)
  return undo && params
    ? pathResources.findLast(({ path }) => undo.op.path === path || undo.op.path.startsWith(`${path}/`))?.kind
    : kindOfListAt(action.op.path)
}

const machineKindOf = (node: JsonSchema, resolve: Resolve): ManagedKind | undefined => {
  const { branches } = shapeOf(node, resolve)
  if (branches.length !== 1) return undefined
  const kind = resolve(branches[0].properties?.kind).const
  return (Object.keys(managedKindTargets) as ManagedKind[]).find(key => managedKindTargets[key] === kind)
}

const outputOf = (key: string, type: Output['type'], { description }: JsonSchema, more?: Partial<Output>): Output => ({
  key,
  label: labelOf(key),
  type,
  description: description?.replace(/\s+/g, ' ').trim() ?? '',
  ...more
})

const entryOutputs = (node: JsonSchema, resolve: Resolve, kind?: ManagedKind): Output['item'] => {
  const { branches } = shapeOf(node, resolve)
  const scalar = scalarType(branches)
  if (scalar) return scalar
  if (branches.length === 0 || !branches.every(isObject)) return undefined
  const outputs = fieldOutputs(mergeObjects(branches, resolve), resolve, {}, '', 1, true)
  // An entry that is a machine names itself.
  return kind && managedKindTargets[kind] ? outputs.filter(({ key }) => !key.startsWith('target.')) : outputs
}

const fieldOutputs = (
  object: JsonSchema,
  resolve: Resolve,
  kinds: Readonly<Record<string, ManagedKind>>,
  prefix: string,
  depth: number,
  inList = false
): Output[] =>
  Object.entries(object.properties ?? {}).flatMap(([name, child]): Output[] => {
    const key = prefix + name
    const node = resolve(child)
    const { branches } = shapeOf(node, resolve)
    const scalar = scalarType(branches)
    if (scalar) return [outputOf(key, scalar, node)]
    if (branches.length === 1 && branches[0].type === 'array') {
      const item = inList ? undefined : entryOutputs(resolve(branches[0].items as JsonSchema), resolve, kinds[key])
      return [outputOf(key, 'array', node, { ...(kinds[key] && { kind: kinds[key] }), ...(item && { item }) })]
    }
    if (branches.length > 0 && branches.every(isObject) && depth < deepest)
      return fieldOutputs(mergeObjects(branches, resolve), resolve, kinds, `${key}.`, depth + 1, inList)
    return [outputOf(key, 'object', node)]
  })

/** What a step answers with, as later steps name it. */
export const stepOutputsOf = (action: NamedAction, createdKind: ManagedKind | undefined): Output[] => {
  const { creates } = stepFactsOf(action)
  const schema: JsonSchema = z.toJSONSchema(action.op.response, { io: 'output', unrepresentable: 'any' })
  const resolve = resolveIn(schema)
  const { branches } = shapeOf(resolve(schema), resolve)
  const kinds = listKindsOf(action)
  const created =
    creates && createdKind
      ? [outputOf(creates.output, 'resource', { description: 'What this step created.' }, { kind: createdKind })]
      : []
  if (branches.length === 1 && branches[0].type === 'array') {
    const item = entryOutputs(resolve(branches[0].items as JsonSchema), resolve, kinds.items)
    return [outputOf(listKey, 'array', {}, { ...(kinds.items && { kind: kinds.items }), ...(item && { item }) })]
  }
  if (branches.length === 0 || !branches.every(isObject)) return created
  const object = mergeObjects(branches, resolve)
  const isPage = object.properties?.total !== undefined && listFields.some(name => object.properties?.[name])
  const target = object.properties?.target && resolve(object.properties.target)
  const machine = target && machineKindOf(target, resolve)
  const own =
    machine && creates?.output !== machineKey
      ? [outputOf(machineKey, 'resource', { description: 'The machine.' }, { kind: machine })]
      : []
  return [
    ...created,
    ...own,
    ...fieldOutputs(object, resolve, kinds, '', 0).filter(
      ({ key }) =>
        !(isPage && pageFacts.has(key)) &&
        !(machine && key.startsWith('target.')) &&
        !(creates && key.startsWith(`${creates.output}.`))
    )
  ]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** An entry of a list with what names it, so that a loop can hand it to a step as it is. */
const identified = (kind: ManagedKind, entry: unknown, given: Readonly<Record<string, string>>): unknown => {
  if (!isRecord(entry) || isRecord(entry.target)) return entry
  const ref = refOfEntry(kind, entry, given)
  return ref && 'id' in ref ? { ...entry, id: ref.id, ...('hostId' in ref && { hostId: ref.hostId }) } : entry
}

const valueAt = (value: unknown, path: readonly string[], change: (found: unknown) => unknown): unknown => {
  const [key, ...rest] = path
  if (key === undefined) return change(value)
  return isRecord(value) && key in value ? { ...value, [key]: valueAt(value[key], rest, change) } : value
}

/** The answer of an operation as the outputs of its step, with the object that it created. */
export const outputsOfResult = (
  action: NamedAction,
  createdKind: ManagedKind | undefined,
  result: unknown,
  given: Readonly<Record<string, string>>
): { outputs: Record<string, unknown>; created?: ManagedRef } => {
  const { creates } = stepFactsOf(action)
  let outputs: unknown = Array.isArray(result) ? { [listKey]: result } : result
  if (!isRecord(outputs)) return { outputs: {} }
  for (const [path, kind] of Object.entries(listKindsOf(action)))
    outputs = valueAt(outputs, path.split('.'), list =>
      Array.isArray(list) ? list.map(entry => identified(kind, entry, given)) : list
    )
  const found = outputs as Record<string, unknown>
  const inside = creates && found[creates.output]
  const created = creates && createdKind ? refOfEntry(createdKind, isRecord(inside) ? inside : found, given) : undefined
  return {
    outputs: {
      ...found,
      ...(isRecord(found.target) && creates?.output !== machineKey && { [machineKey]: found.target }),
      ...(creates && created && { [creates.output]: created })
    },
    ...(created && { created })
  }
}
