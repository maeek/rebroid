import { fieldReference, hasActionInputBinding } from '@rebroid/core/automation/command-registry'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertWithinRunLimits } from '@/server/orchestrator/automations/run-limits'
import { StepPermissionError } from '@/server/orchestrator/automations/target-permissions'
import { missingRight } from '../action-access'
import { assertAssistantOperation, assertScopesBesides, rulesOfOperation } from '../assistant-rule'
import { wholeBody } from '../run-operation'
import { managementSteps, type ManagementStep } from './management-steps'
import { operationInputOf } from './to-operation'
import type { StepField } from './step-fields'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { AssistantSubject } from '@/server/orchestrator/automations/assistant-rules'
import type { ManagedRef } from '@rebroid/core/automation/management/action'
import type { z } from 'zod'

/**
 * Checks a management step of a workflow that is saved or about to be started: what the account, its token and the
 * rules let it do, and what is written in its fields. Web checks all of it again when the step runs.
 */

type Values = Record<string, unknown>
type Path = readonly (string | number)[]

export type WrittenStep = { uses: string; with: Values }

/** What plans a run later, whose management steps have limits of their own. */
export type PlannedTrigger = 'schedule' | 'webhook'

type Account = Pick<OperationActor, 'ownerUserId' | 'isPlatformAdmin' | 'permissions' | 'tokenId' | 'scopes'> &
  AssistantSubject

/** Says what is wrong with a field, or with the step when there is none. */
type Report = (field: string | null, error: PublicActionError) => void

const isRecord = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether the field gets its value only when the step runs. */
export const isBound = (value: unknown) => hasActionInputBinding(value) || (isRecord(value) && '$input' in value)

/** Names nothing that is there. It only has the form of a ref. */
const someObject = { hostId: 'later', uuid: 'later', id: 'later', name: 'later' } as unknown as ManagedRef
const someValue = { string: 'later', number: 1, boolean: true } as const

const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

const laterValue = ({ facts }: StepField) => {
  if (facts.type === 'resource') return facts.many ? [someObject] : someObject
  return facts.type in someValue ? someValue[facts.type as keyof typeof someValue] : undefined
}

/** The values as they are written, with something in place of each that comes later, and where those go. */
const writtenValues = (fields: readonly StepField[], given: Values, at: Path, later: Path[]): Values =>
  Object.fromEntries(
    fields.flatMap((field): [string, unknown][] => {
      const value = given[field.name]
      if (value === undefined) return []
      const path = 'key' in field.from ? [...at, field.from.key] : undefined
      if (isBound(value)) {
        if (path) later.push(path)
        return [[field.name, laterValue(field)]]
      }
      if (field.facts.type === 'resource' && Array.isArray(value)) {
        if (path && value.some(isBound)) later.push(path)
        return [[field.name, value.map((entry: unknown) => (isBound(entry) ? someObject : entry))]]
      }
      const inside = field.fields && isRecord(value) && path
      return [[field.name, inside ? writtenValues(field.fields ?? [], value, path, later) : value]]
    })
  )

const startsWith = (path: Path, start: Path) => start.every((part, index) => path[index] === part)

/** An issue at a value that comes later, or at something that holds one, can be wrong about it. */
const isAbout = (path: Path, later: readonly Path[]) =>
  later.some(other => startsWith(path, other) || startsWith(other, path))

/** Where the field of a step is that the operation calls by another name, such as `owner` for `ownerUserId`. */
const fieldAt = (fields: readonly StepField[], [key, ...rest]: Path): string[] => {
  if (key === undefined) return []
  const field = fields.find(({ from }) => 'key' in from && from.key === key)
  return [field?.name ?? String(key), ...(field?.fields ? fieldAt(field.fields, rest) : rest.map(String))]
}

const missingFields = (fields: readonly StepField[], given: Values, at: string): string[] =>
  fields.flatMap(({ name, facts, fields: inside }) => {
    const value = given[name]
    if (value === undefined) return facts.required ? [at + name] : []
    return inside && isRecord(value) && !isBound(value) ? missingFields(inside, value, `${at}${name}.`) : []
  })

const reportIssues = (
  schema: z.ZodType | undefined,
  value: unknown,
  { step, later, report }: { step: ManagementStep; later: readonly Path[]; report: Report }
) => {
  const checked = schema?.safeParse(value)
  for (const { path, message } of checked?.error?.issues ?? []) {
    const at = path.map(part => (typeof part === 'symbol' ? String(part) : part))
    if (isAbout(at, later)) continue
    const field = fieldAt(step.fields, at).join('.')
    report(field || null, invalid(field ? `${field}: ${message}` : message))
  }
}

/** Checks the fields, and answers with the body as far as it is known. */
const checkFields = (step: ManagementStep, given: Values, report: Report): unknown => {
  const missing = missingFields(step.fields, given, '')
  for (const field of missing) report(field, invalid(`${field} is missing.`))
  const later: Path[] = []
  const values = writtenValues(step.fields, given, [], later)
  if (missing.length > 0) return values
  try {
    const { body, query } = operationInputOf(step, values)
    const { op } = step.action
    const whole = wholeBody(step.action, body as Values | undefined)
    reportIssues(op.body, whole, { step, later, report })
    reportIssues(op.query, query, { step, later, report })
    return whole
  } catch (error) {
    if (!(error instanceof PublicActionError)) throw error
    report(null, error)
    return values
  }
}

const assertAccount = (account: Account, { action, facts }: ManagementStep) => {
  const missing = missingRight(account, action)
  if (missing?.reason === 'administrator') throw forbiddenError(`Only administrators can use "${facts.uses}".`)
  if (missing) throw new StepPermissionError({ uses: facts.uses, permission: missing.detail }, null)
  const { scope } = action.op
  if (account.tokenId === undefined) return
  if (!account.scopes?.includes(scope)) throw forbiddenError(`This token needs the scope ${scope}.`)
  assertScopesBesides(account.scopes, action.op)
}

const attempt = (report: Report, check: () => void) => {
  try {
    check()
  } catch (error) {
    if (!(error instanceof PublicActionError)) throw error
    report(null, error)
  }
}

/** Whether the author of the workflow saw which object this is. `seen` has what the earlier steps give. */
const isSeen = (value: unknown, seen: (ref: NonNullable<ReturnType<typeof fieldReference>>) => boolean): boolean => {
  if (Array.isArray(value)) return value.every(entry => isSeen(entry, seen))
  if (!isBound(value)) return true
  const ref = fieldReference(value)
  return ref !== undefined && seen(ref)
}

const unseenFields = (fields: readonly StepField[], given: Values, seen: Parameters<typeof isSeen>[1]): string[] =>
  fields.flatMap(({ name, facts, fields: inside }) => {
    const value = given[name]
    if (value === undefined || value === null) return []
    if (facts.type === 'resource') return isSeen(value, seen) ? [] : [name]
    return inside && isRecord(value) ? unseenFields(inside, value, seen).map(field => `${name}.${field}`) : []
  })

/** What the steps before this one say about the objects that they name or create. */
export type SeenObjects = Parameters<typeof isSeen>[1]

export const checkManagementStep = (
  account: Account,
  written: WrittenStep,
  {
    trigger,
    seen,
    isDelivered,
    report
  }: { trigger?: PlannedTrigger; seen: SeenObjects; isDelivered: (value: unknown) => boolean; report: Report }
) => {
  const step = managementSteps.get(written.uses)
  if (!step) {
    report(null, invalid(`This release cannot do "${written.uses}".`))
    return
  }
  const { action } = step
  // What nobody can change in the step comes first, although the rules depend on what its fields ask for.
  const inFields: Parameters<Report>[] = []
  const body = checkFields(step, written.with, (...problem) => inFields.push(problem))
  attempt(report, () => assertAccount(account, step))
  attempt(report, () => assertAssistantOperation(account, action.op, body))
  if (trigger) attempt(report, () => assertWithinRunLimits(trigger, rulesOfOperation(action.op, body)))
  if (trigger === 'webhook' && action.administrator)
    report(null, forbiddenError(`Workflows that a webhook starts can never use "${written.uses}".`))
  for (const problem of inFields) report(...problem)
  if (trigger !== 'webhook' || !action.losesData) return
  for (const { name, facts } of step.fields)
    if (facts.type !== 'resource' && isDelivered(written.with[name]))
      report(
        name,
        invalid(`${name}: the sender of the webhook decides this value and the step can lose data. Write it here.`)
      )
  for (const field of unseenFields(step.fields, written.with, seen))
    report(
      field,
      invalid(
        `${field}: a webhook starts this workflow and the step can lose data. Name its object here, or take one that the run created.`
      )
    )
}
