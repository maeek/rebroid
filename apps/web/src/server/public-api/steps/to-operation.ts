import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { takesNoBody } from '../named-actions'
import { hostOfRef, paramsOfRef, valueOfRef } from './resources'
import type { ManagementStep } from './management-steps'
import type { StepField } from './step-fields'
import type { OperationInput } from '../run-operation'
import type { ManagedKind, ManagedRef } from '@rebroid/core/automation/management/action'

const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isRef = (value: unknown): value is ManagedRef =>
  isRecord(value) && ['id', 'uuid', 'name'].some(key => typeof value[key] === 'string')

type Named = { field: string; kind: ManagedKind; ref: ManagedRef }

const refsOf = (value: unknown, field: string): ManagedRef[] => {
  const refs = Array.isArray(value) ? value : [value]
  if (!refs.every(isRef)) throw invalid(`${field} does not name an object.`)
  return refs
}

/** A machine that is written as a target, without the name that only people read. */
const withoutLabel = (value: unknown) => {
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'label'))
}

/** A value as it stands in an address. */
const addressText = (value: unknown, field: string): string => {
  if (Array.isArray(value)) return value.map(entry => addressText(entry, field)).join(',')
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  throw invalid(`${field} has to be a plain value.`)
}

/** What the operation takes for the value of a field. Collects the objects that the field names. */
const valueFor = (field: StepField, value: unknown, path: string, named: Named[]): unknown => {
  if (value === null) return null
  const { facts } = field
  if (facts.type === 'resource') {
    const refs = refsOf(value, path)
    named.push(...refs.map(ref => ({ field: path, kind: facts.kind, ref })))
    return facts.many ? refs.map(valueOfRef) : valueOfRef(refs[0])
  }
  if (field.fields && isRecord(value)) return objectFor(field.fields, value, `${path}.`, named)
  return field.name === 'target' ? withoutLabel(value) : value
}

const objectFor = (fields: readonly StepField[], given: Record<string, unknown>, prefix: string, named: Named[]) => {
  const byName = new Map(fields.map(field => [field.name, field]))
  return Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) => {
      const field = byName.get(name)
      if (!field) throw invalid(`${prefix}${name} is not a field of this step.`)
      if (value === undefined || !('key' in field.from)) return []
      return [[field.from.key, valueFor(field, value, prefix + name, named)]]
    })
  )
}

const pathFor = (fields: readonly StepField[], given: Record<string, unknown>, named: Named[]) => {
  const params: Record<string, string> = {}
  const body: Record<string, unknown> = {}
  for (const { name, from } of fields) {
    if (from.in !== 'path') continue
    const value = given[name]
    if (value === undefined || value === null) throw invalid(`${name} is missing.`)
    if ('param' in from) {
      params[from.param] = addressText(value, name)
      continue
    }
    const [ref] = refsOf(value, name)
    const found = paramsOfRef(from.resource, ref)
    for (const [param, text] of [...Object.entries(found.params), ...Object.entries(found.body)])
      if (text === undefined) throw invalid(`${name} names no ${param === 'hostId' ? 'host' : param}.`)
    Object.assign(params, found.params)
    Object.assign(body, found.body)
    named.push({ field: name, kind: from.resource.kind, ref })
  }
  return { params, body }
}

/** An operation is about one host, and a name alone could be another object there. */
const assertOneHost = (named: readonly Named[], hostId: string | undefined) => {
  if (hostId === undefined) return
  const other = named.find(({ kind, ref }) => {
    const own = hostOfRef(kind, ref)
    return own !== undefined && own !== hostId
  })
  if (other) throw invalid(`${other.field} names an object of another host.`)
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The request to the public API that a step is, from the values that its run gave it. */
export const operationInputOf = (step: ManagementStep, given: Record<string, unknown>): OperationInput => {
  const named: Named[] = []
  const inPath = pathFor(step.fields, given, named)
  const placed = (place: 'query' | 'body') => step.fields.filter(({ from }) => from.in === place)
  const known = new Set(step.fields.map(({ name }) => name))
  const unknown = Object.keys(given).find(name => !known.has(name))
  if (unknown !== undefined) throw invalid(`${unknown} is not a field of this step.`)
  const only = (fields: readonly StepField[]) =>
    Object.fromEntries(fields.flatMap(({ name }) => (given[name] === undefined ? [] : [[name, given[name]]])))
  const inBody = placed('body')
  const inQuery = placed('query')
  const body = { ...objectFor(inBody, only(inBody), '', named), ...inPath.body }
  const query = objectFor(inQuery, only(inQuery), '', named)
  // Some operations take no body at all for what is usually wanted, and refuse an empty one.
  const isLeftOut = Object.keys(body).length === 0 && takesNoBody(step.action)
  assertOneHost(named, inPath.params.hostId ?? textOf(body.hostId) ?? textOf(query.hostId))
  return {
    params: inPath.params,
    query: Object.fromEntries(
      Object.entries(query).flatMap(([key, value]) => (value === null ? [] : [[key, addressText(value, key)]]))
    ),
    ...(step.action.op.body && !isLeftOut && { body })
  }
}
