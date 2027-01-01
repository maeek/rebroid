import 'server-only'
import { z } from 'zod'
import { reauthorizeApiToken, type ApiTokenActor } from '@/server/auth/api-tokens'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { assertAssistantOperation, assistantActionsOf, hasScopesBesides } from '@/server/public-api/assistant-rule'
import { publicOperations } from '@/server/public-api/registry'
import { requestedMachine } from '@/server/public-api/target-input'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { assistantRule, featureOfRule } from '@/shared/model/settings/assistant-rules'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { onceForKey } from './repeated-requests'
import { cutAnswer, longestAnswer } from './run-answer'
import { defineTool, json, text, type ToolCall } from './tool'
import type { AssistantAction } from '@/server/public-api/operation'

type Operation = (typeof publicOperations)[number]
type NamedAction = AssistantAction & { name: string; op: Operation }

/** What the public API can do, under the names that assistants use. */
export const namedActions: readonly NamedAction[] = publicOperations.flatMap((op: Operation) =>
  assistantActionsOf(op).flatMap(action => (action.name ? [{ ...action, name: action.name, op }] : []))
)
const actionByName = new Map(namedActions.map(action => [action.name, action]))

/** The tool that runs an action. */
const toolOf = ({ op, losesData }: NamedAction) => {
  if (op.method === 'GET') return 'read'
  return losesData ? 'manage_irreversibly' : 'manage'
}

/** Whether the token, its owner and the administrator allow the action. */
const mayUse = ({ scopes, isPlatformAdmin, permissions }: ApiTokenActor, action: NamedAction) => {
  const { op, rule } = action
  const needs = assistantRule(rule)
  const has = (permission: PermissionId) => hasPermission(permissions, permission)
  const anyOf = action.permissions ?? needs.anyPermission
  return (
    scopes.includes(op.scope) &&
    hasScopesBesides(scopes, op) &&
    personalTokenScopeOptions(isPlatformAdmin).includes(op.scope) &&
    (isPlatformAdmin ||
      (!needs.administrator &&
        !action.administrator &&
        (!needs.permissions || needs.permissions.every(has)) &&
        (!anyOf || anyOf.some(has)))) &&
    assistantMay(scopes, rule)
  )
}

/** The actions that the token can use now. */
const readActions = async (actor: ApiTokenActor) => {
  const features = await loadFeatureFlags()
  return namedActions.filter(action => {
    const feature = featureOfRule(action.rule)
    return (!feature || isFeatureEffective(features, feature)) && mayUse(actor, action)
  })
}

type JsonSchema = z.core.JSONSchema.BaseSchema

const schemaOf = (schema: z.ZodType): JsonSchema => {
  const result = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' })
  delete result.$schema
  return result
}

const accepts = (schema: z.core.JSONSchema._JSONSchema | undefined, value: unknown) =>
  typeof schema === 'object' && (schema.const === value || Boolean(schema.enum?.includes(value as string)))

/** The body without what the name of the action already says. */
const bodyOf = ({ op, when = {} }: NamedAction) => {
  if (!op.body) return undefined
  const fixed = Object.entries(when)
  let schema = schemaOf(op.body)
  const branches = (schema.oneOf ?? schema.anyOf)?.filter(
    (branch): branch is JsonSchema =>
      typeof branch === 'object' && fixed.every(([field, value]) => accepts(branch.properties?.[field], value))
  )
  if (fixed.length > 0 && branches?.length === 1) schema = { ...branches[0], $defs: schema.$defs }
  if (!schema.properties) return schema
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties).filter(([field]) => !(field in when))),
    required: schema.required?.filter(field => !(field in when))
  }
}

const paramsOf = ({ path }: Operation) => Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => name)

const asSentence = (words: string) => (/[.!?:]$/.test(words) ? words : `${words}.`)

const describe = (action: NamedAction) => {
  const params = paramsOf(action.op)
  return {
    action: action.name,
    description: [action.op.summary, action.op.description, action.description]
      .flatMap(words => (words ? [asSentence(words)] : []))
      .join(' '),
    tool: toolOf(action),
    ...(params.length > 0 && { params }),
    ...(action.op.query && { query: schemaOf(action.op.query) }),
    body: bodyOf(action)
  }
}

export const listActions = defineTool({
  name: 'list_actions',
  title: 'List actions',
  description:
    'Lists what you may manage besides using a machine: devices, virtual machines, workspaces, apps, schedules and more, each with the tool that runs it. Name actions in `actions` to get what they take.',
  input: z.strictObject({
    actions: z.array(z.string().max(120)).min(1).max(20).optional().describe('Actions to describe in full.')
  }),
  hints: { readOnly: true },
  run: async ({ actions }, { actor }) => {
    const offered = await readActions(actor)
    if (!actions)
      return json(
        offered.map(action => ({ action: action.name, description: action.op.summary, tool: toolOf(action) }))
      )
    const unknown = actions.filter(name => !offered.some(action => action.name === name))
    if (unknown.length > 0)
      throw new PublicActionError(`Not available to you: ${unknown.join(', ')}.`, { code: 'validation' })
    return json(offered.filter(({ name }) => actions.includes(name)).map(describe))
  }
})

const requestFields = {
  action: z.string().min(1).max(120).describe('From list_actions.'),
  params: z.record(z.string().max(40), z.string().max(255)).default({}).describe('The `params` of the action.')
}
const body = z.record(z.string(), z.unknown()).optional().describe('What the action takes in `body`.')
type Request = {
  action: string
  params: Record<string, string>
  query?: Record<string, string | number | boolean>
  body?: Record<string, unknown>
}

const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

const partsOf = (op: Operation, params: Record<string, string>) => {
  const names = paramsOf(op)
  const unknown = Object.keys(params).filter(name => !names.includes(name))
  const missing = names.filter(name => !params[name])
  if (unknown.length > 0 || missing.length > 0)
    throw invalid(
      names.length > 0 ? `This action takes these params: ${names.join(', ')}.` : 'This action takes no params.'
    )
  return op.path
    .slice(1)
    .split('/')
    .map(segment => (segment.startsWith('{') ? params[segment.slice(1, -1)] : segment))
}

const runAction = async (
  { action: name, params, query, body: sent }: Request,
  tool: ReturnType<typeof toolOf>,
  { actor, signal }: ToolCall
) => {
  const action = actionByName.get(name)
  if (!action) throw invalid(`There is no action ${name}. Call list_actions.`)
  if (toolOf(action) !== tool)
    throw invalid(
      action.losesData
        ? `${name} can lose data for good: ${action.op.summary}. Run it with manage_irreversibly.`
        : `Run ${name} with ${toolOf(action)}.`
    )
  const { op, when } = action
  if (!actor.scopes.includes(op.scope))
    throw new PublicActionError(`This token needs the scope ${op.scope}.`, { code: 'forbidden', status: 403 })
  // The owner may have lost the right to give the scope since the token was made.
  reauthorizeApiToken(actor.ownerUserId, actor.tokenId, op.scope)
  if (!op.body && sent && Object.keys(sent).length > 0) throw invalid('This action takes no body.')
  const input = op.body && (sent || when) ? { ...sent, ...when } : undefined
  assertAssistantOperation(actor, op, input)
  const checked = op.body?.safeParse(input)
  if (checked && !checked.success) throw invalid(`The body is not valid.\n${z.prettifyError(checked.error)}`)
  const parts = partsOf(op, params)
  const matched = op.match(parts)
  if (!matched) throw invalid('One of the params is not an id or a name.')
  const url = new URL(`http://rebroid.invalid/api/public/v1/${parts.map(encodeURIComponent).join('/')}`)
  for (const [field, value] of Object.entries(query ?? {})) url.searchParams.set(field, String(value))
  const request = new Request(url, { method: op.method, signal })
  return op.execute({ actor, params: matched, request, url, requestId: crypto.randomUUID() }, input)
}

/** What the audit log keeps: the action and what it is about, never what somebody typed. */
const auditedRequest = ({ action, params, body: sent }: Request) => {
  const machine = requestedMachine(sent)
  return { action, ...params, ...(machine && auditedTarget(machine)) }
}

/** What a log may take of an answer. The rest is room for what is beside it. */
const longestLog = 40_000

/** The newest lines that fit, which are the last ones, or none when not even one does. */
const newestOf = <Line>(lines: readonly Line[]) => {
  let first = lines.length
  let length = 0
  while (first > 0) {
    length += JSON.stringify(lines[first - 1]).length + 1
    if (length > longestLog) break
    first -= 1
  }
  return lines.slice(first)
}

/** Where answers have a log, oldest line first: one text, or a list of lines. Other lists are `items`. */
const logFields = ['output', 'entries', 'lines'] as const

/** Leaves out the start of a log, because what went wrong is in its last lines. */
const withNewestLines = (result: object) => {
  for (const field of logFields) {
    const log = (result as Record<string, unknown>)[field]
    const lines: unknown = typeof log === 'string' ? log.split('\n') : log
    if (!Array.isArray(lines)) continue
    const newest = newestOf(lines)
    if (newest.length === 0 || newest.length === lines.length) continue
    return {
      note: `The oldest ${lines.length - newest.length} of ${lines.length} lines are left out.`,
      ...result,
      [field]: typeof log === 'string' ? newest.join('\n') : newest
    }
  }
  return result
}

/** What others wrote can be in it: names, logs, notes. */
const answerOf = (result: unknown) => {
  const whole = JSON.stringify(result ?? { done: true })
  const isCut = whole.length > longestAnswer && typeof result === 'object' && result !== null
  return text(
    cutAnswer(isCut ? JSON.stringify(withNewestLines(result)) : whole, 'Ask for less, with a filter or a smaller page.')
  )
}

export const readAction = defineTool({
  name: 'read',
  title: 'Read from Rebroid',
  description:
    'Runs an action of list_actions that only reads, such as a list, details, a log or statistics. Nothing changes.',
  input: z.strictObject({
    ...requestFields,
    query: z
      .record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean()]))
      .optional()
      .describe('Filters and the page, from `query` of the action.')
  }),
  hints: { readOnly: true },
  audit: auditedRequest,
  run: async (request, call) => answerOf(await runAction(request, 'read', call))
})

const key = z
  .string()
  .regex(/^[!-~]{1,128}$/)
  .describe('A new random text for each change you want.')

const change = async (
  { key: once, ...request }: Request & { key: string },
  tool: 'manage' | 'manage_irreversibly',
  call: ToolCall
) =>
  answerOf(
    await onceForKey(
      {
        tokenId: call.actor.tokenId,
        key: once,
        request: [tool, request],
        secret: actionByName.get(request.action)?.secret
      },
      () => runAction(request, tool, call)
    )
  )

export const manage = defineTool({
  name: 'manage',
  title: 'Manage Rebroid',
  description:
    'Runs an action of list_actions that changes something, such as creating or starting a machine. Send the same `key` again when you got no answer: the change then happens only once.',
  input: z.strictObject({ ...requestFields, body, key }),
  hints: { readOnly: false, idempotent: true },
  audit: auditedRequest,
  run: (request, call) => change(request, 'manage', call)
})

export const manageIrreversibly = defineTool({
  name: 'manage_irreversibly',
  title: 'Manage Rebroid, with loss of data',
  description:
    'Runs an action of list_actions that can lose data for good, such as deleting a machine or a volume. Tell the person what will be lost first. Send the same `key` again when you got no answer.',
  input: z.strictObject({ ...requestFields, body, key }),
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: auditedRequest,
  run: (request, call) => change(request, 'manage_irreversibly', call)
})
