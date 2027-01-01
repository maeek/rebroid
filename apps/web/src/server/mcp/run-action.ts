import 'server-only'
import { z } from 'zod'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { PublicActionError } from '@/server/errors/public-action-error'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { assertAssistantOperation } from '@/server/public-api/assistant-rule'
import { requestedMachine } from '@/server/public-api/target-input'
import {
  bodyOf,
  machineOf,
  namedActions,
  paramsOf,
  queryOf,
  toolOf,
  unknownAction,
  type JsonSchema,
  type NamedAction,
  type Operation
} from './actions'
import { closest } from './closest'
import { actionMachine } from './machine-names'
import { usableMachine } from './machines'
import { readAnswer, type ReadView } from './read-answer'
import { asRead, isEmpty, pick } from './render'
import { onceForKey } from './repeated-requests'
import { namesMachine, schemaAt, signatureOf } from './signature'
import {
  countField,
  defineTool,
  detailField,
  keyField,
  namesField,
  recordField,
  text,
  textField,
  type RunningCall
} from './tool'

const actionByName = new Map(namedActions.map(action => [action.name, action]))

type Query = Record<string, string | number | boolean>
type Request = {
  action: string
  machine?: string
  params?: Record<string, string>
  query?: Query
  body?: Record<string, unknown>
}

const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

/** What the audit log keeps: the action and what it is about, never what somebody typed. */
const auditedRequest = ({ action, params, body }: Request) => {
  const machine = requestedMachine(body)
  return { action, ...params, ...(machine && auditedTarget(machine)) }
}

/** The params of a machine that the request names in `machine`. */
const machineParams = async (
  { op, losesData }: NamedAction,
  wanted: string | undefined,
  params: Record<string, string>,
  call: RunningCall
) => {
  if (wanted === undefined) return params
  const machine = machineOf(op)
  if (!machine) throw invalid('This action takes no machine.')
  if (machine.params.some(name => name in params))
    throw invalid(`Send machine or ${machine.params.join(' and ')}, not both.`)
  const target = await actionMachine(call.actor, machine.type, wanted, losesData)
  const found: Record<string, string> = { ...target }
  const named = Object.fromEntries(machine.params.map(name => [name, found[name]]))
  call.about(named)
  return { ...params, ...named }
}

const partsOf = (op: Operation, params: Record<string, string>) => {
  const names = paramsOf(op)
  const unknown = Object.keys(params).filter(name => !names.includes(name))
  const missing = names.filter(name => !params[name])
  if (unknown.length > 0 || missing.length > 0) {
    const machine = machineOf(op)
    const own = names.filter(name => !machine?.params.includes(name))
    const takes = [
      ...(machine ? ['machine'] : []),
      ...(own.length > 0 ? [`these params: ${own.join(', ')}`] : [])
    ].join(' and ')
    throw invalid(`This action takes ${takes || 'no params'}.`)
  }
  return op.path
    .slice(1)
    .split('/')
    .map(segment => (segment.startsWith('{') ? params[segment.slice(1, -1)] : segment))
}

/** The body with the machines that it names by a name or id as the API takes them. */
const withMachines = async (schema: unknown, value: unknown, call: RunningCall): Promise<unknown> => {
  if (typeof value !== 'object' && typeof value !== 'string') return value
  const node = schema as JsonSchema
  if (typeof value === 'string') {
    if (!namesMachine(node)) return value
    const target = await usableMachine(call.actor, value)
    call.about(auditedTarget(target))
    return target
  }
  if (value === null || Array.isArray(value) || !node?.properties) return value
  const { properties } = node
  return Object.fromEntries(
    await Promise.all(
      Object.entries(value).map(
        async ([key, child]) => [key, await withMachines(properties[key], child, call)] as const
      )
    )
  )
}

const mostIssues = 5
const longestType = 600

/** What is wrong with a body, each with what belongs there, so that the next request can be right. */
const wrongBody = (schema: JsonSchema, error: z.ZodError) => {
  const lines = error.issues.slice(0, mostIssues).map(({ path, message }) => {
    const at = schemaAt(schema, path)
    const type = at === undefined ? '' : signatureOf(at)
    const description = typeof at === 'object' && at.description ? ` ${at.description}` : ''
    const fields =
      typeof at === 'object' && at.properties ? ` It has the fields ${Object.keys(at.properties).join(', ')}.` : ''
    const takes = type && type.length <= longestType ? ` Takes ${type}.` : fields
    return `- ${z.core.toDotPath([...path]) || 'body'}: ${message}.${takes}${description}`
  })
  const more = error.issues.length - lines.length
  return invalid(['The body is not valid.', ...lines, ...(more > 0 ? [`${more} more problems.`] : [])].join('\n'))
}

type Prepared = { action: NamedAction; run: (query?: Query) => Promise<unknown> }

/** Checks a request in full. What it gives back runs the action, which checks everything about the account itself. */
const prepare = async (
  { action: name, machine, params = {}, body: sent }: Request,
  tool: ReturnType<typeof toolOf>,
  call: RunningCall
): Promise<Prepared> => {
  const { actor, signal } = call
  const action = actionByName.get(name)
  if (!action) throw await unknownAction(actor, [name])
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
  const given = op.body && (sent || when) ? { ...sent, ...when } : undefined
  assertAssistantOperation(actor, op, given)
  const schema = bodyOf(action)
  const input = given && schema ? await withMachines(schema, given, call) : given
  const checked = op.body?.safeParse(input)
  if (checked && !checked.success) throw wrongBody(schema ?? {}, checked.error)
  const parts = partsOf(op, await machineParams(action, machine, params, call))
  const matched = op.match(parts)
  if (!matched)
    throw invalid('A param is no id or name that this action takes: letters, digits, and dots, dashes, colons and _.')
  return {
    action,
    run: (query = {}) => {
      const url = new URL(`http://rebroid.invalid/api/public/v1/${parts.map(encodeURIComponent).join('/')}`)
      for (const [field, value] of Object.entries(query)) url.searchParams.set(field, String(value))
      const request = new Request(url, { method: op.method, signal })
      return op.execute({ actor, params: matched, request, url, requestId: crypto.randomUUID() }, input)
    }
  }
}

type Part = { search?: string; limit?: number; after: number; detail: ReadView['detail']; fields?: string[] }

const defaultLimit = 20
const defaultLines = 50
const largestPage = 100
/** Enough for a search over a list whose action has none, and not so many that one answer reads everything. */
const mostPages = 10
const mostLines = 1_000

/** The smallest number of lines that the action takes and that is enough. */
const linesFor = (field: unknown, wanted: number) => {
  const { enum: choices, maximum } = (field ?? {}) as JsonSchema
  if (choices) return Number(choices.find(choice => Number(choice) >= wanted) ?? choices.at(-1))
  return Math.min(wanted, maximum ?? wanted)
}

type Page = { items?: unknown[]; events?: unknown[]; total: number; page?: number }
const itemsOf = (page: Page) => page.items ?? page.events ?? []

/**
 * Reads the part that was asked for. Pages and searches are those of the action where it has them, so that a long list
 * is not read whole. The answer does the rest.
 */
const readPart = async ({ run }: Prepared, own: Readonly<Record<string, unknown>>, query: Query, part: Part) => {
  const { search, after } = part
  const searches = Boolean(search) && 'search' in own
  const asked: Query = { ...query, ...(searches && search ? { search } : {}) }
  const tail = ['tail', 'lines'].find(name => name in own)
  if (tail) {
    const wanted = linesFor(own[tail], search ? mostLines : after + Math.max(part.limit ?? defaultLines, 1))
    const result = await run({ ...asked, [tail]: wanted })
    const mostRead = linesFor(own[tail], Infinity)
    return { result, view: { hasOlder: countLines(result) >= wanted, mostRead, ...(searches && { searched: wanted }) } }
  }
  if (!('pageSize' in own)) return { result: await run(asked), view: searches ? { search: undefined } : {} }
  const limit = Math.min(Math.max(part.limit ?? defaultLimit, 1), largestPage)
  const isWhole = Boolean(search) && !searches
  const pageSize = isWhole ? largestPage : limit
  const firstPage = isWhole ? 1 : Math.floor(after / pageSize) + 1
  const first = (await run({ ...asked, page: firstPage, pageSize })) as Page
  // Some lists answer with their last page in place of one behind it.
  const items = first.page === undefined || first.page === firstPage ? [...itemsOf(first)] : []
  const lastPage = isWhole
    ? Math.min(Math.ceil(first.total / pageSize), mostPages)
    : Math.floor((after + limit - 1) / pageSize) + 1
  for (let page = firstPage + 1; page <= lastPage && items.length > 0 && (page - 1) * pageSize < first.total; page++)
    items.push(...itemsOf((await run({ ...asked, page, pageSize })) as Page))
  const start = after - (firstPage - 1) * pageSize
  return isWhole
    ? { result: { ...first, items, events: undefined }, view: { notSearched: first.total - items.length } }
    : { result: { ...first, items: items.slice(start, start + limit), events: undefined }, view: { isPage: true } }
}

const countLines = (result: unknown) => {
  const { output, entries, lines } = (result ?? {}) as Record<string, unknown>
  const log = output ?? entries ?? lines
  if (typeof log === 'string') return log.trimEnd().split('\n').length
  return Array.isArray(log) ? log.length : 0
}

/** The fields that an answer can have: those of the object, or of an item and what is beside the list. */
export const answerFields = ({ op }: NamedAction) => {
  const schema = z.toJSONSchema(op.response, { io: 'output', unrepresentable: 'any' })
  const fields = new Set<string>()
  const visit = (node: unknown, prefix: string, depth: number) => {
    const { $ref, type, properties, items, additionalProperties, anyOf = [], oneOf = [] } = (node ?? {}) as JsonSchema
    if (depth > 10) return
    // An object with keys of its own, such as labels, or a value of which the schema does not say what it is.
    if (additionalProperties || !($ref || type || anyOf.length || oneOf.length)) fields.add(`${prefix}*`)
    if ($ref) visit(schema.$defs?.[$ref.split('/').at(-1) ?? ''], prefix, depth + 1)
    for (const branch of [...anyOf, ...oneOf]) visit(branch, prefix, depth + 1)
    if (items) visit(items, prefix, depth + 1)
    for (const [name, child] of Object.entries(properties ?? {})) {
      fields.add(prefix + name)
      visit(child, `${prefix}${name}.`, depth + 1)
      // The items of a page are what the fields of the action are about.
      if (prefix === '' && ['items', 'events'].includes(name) && properties?.total) visit(child, '', depth + 1)
    }
  }
  visit(schema, '', 0)
  return fields
}

const assertFields = (action: NamedAction, asked: readonly string[] | undefined) => {
  if (!asked) return
  const known = answerFields(action)
  const isOpen = (path: string) =>
    path.split('.').some((_, at, parts) => known.has([...parts.slice(0, at), '*'].join('.')))
  const unknown = asked.filter(path => !known.has(path) && !isOpen(path))
  if (unknown.length === 0 || known.size === 0) return
  const names = unknown.flatMap(path =>
    closest(
      [...known].filter(name => !name.endsWith('*')),
      path,
      3
    )
  )
  throw invalid(
    `There is no field ${unknown.join(', ')}. ${names.length > 0 ? `The closest: ${names.join(', ')}.` : `There are: ${[...known].filter(path => !path.includes('.')).join(', ')}.`}`
  )
}

const assertQuery = (action: NamedAction, query: Query) => {
  const { filters, own } = queryOf(action)
  const known = Object.keys(filters?.properties ?? {})
  const unknown = Object.keys(query).filter(name => !known.includes(name))
  if (unknown.length === 0) return
  const replaced = unknown.some(name => name in own) ? ' Use search, limit and after beside query.' : ''
  throw invalid(
    `${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} no filter of ${action.name}.${replaced} ${filters ? `It takes ${signatureOf(filters)}` : 'It takes none.'}`
  )
}

/** The ids in a list of machines whose names say enough: each costs more than the rest of its line. */
const idFields: Readonly<Record<string, readonly string[]>> = {
  '/virtual-machines': ['target', 'target.hostId', 'target.uuid'],
  '/container-workspaces': ['target', 'target.id'],
  '/apps': ['id'],
  '/devices': ['id']
}
const withoutIds = ({ op, short }: NamedAction, result: unknown) => {
  const ids = idFields[op.path]
  const items = (Array.isArray(result) ? result : itemsOf(result as Page)) as { name?: string }[]
  if (!ids || new Set(items.map(({ name = '' }) => asRead(name))).size < items.length) return short
  return short?.filter(path => !ids.includes(path))
}

export const readAction = defineTool({
  name: 'read',
  title: 'Read from Rebroid',
  description:
    'Runs an action that only reads. It shows the fields that matter and names the others: ask for those in `fields`, or for all with detail "full". A list shows 20 items and a log its 50 newest lines.',
  input: z.strictObject({
    action: textField(120),
    machine: textField().optional().describe('Name or id, where the action is about one.'),
    params: recordField(textField(255)).optional(),
    query: recordField(z.union([z.string().max(500), z.number(), z.boolean()]))
      .optional()
      .describe('Filters of the action.'),
    search: textField().optional().describe('Only items or lines with this text.'),
    fields: namesField.optional().describe('Such as ["name", "disks.source"].'),
    detail: detailField,
    limit: countField.optional(),
    after: countField.default(0).describe('How many to skip.')
  }),
  hints: { readOnly: true },
  audit: auditedRequest,
  run: async ({ query = {}, search, fields, detail, limit, after, ...request }, call) => {
    const prepared = await prepare(request, 'read', call)
    const { action } = prepared
    assertFields(action, fields)
    assertQuery(action, query)
    const part = { search, fields, detail, limit, after }
    const { result, view } = await readPart(prepared, queryOf(action).own, query, part)
    return text(readAnswer(result, { ...part, short: withoutIds(action, result), ...view }))
  }
})

/** Says what something is called, whatever the action that reads it shows first. */
const identity = ['id', 'target', 'hostId', 'uuid', 'name', 'jobId', 'state', 'status']

/**
 * The action that reads what another one changed: the same thing, or the one that it belongs to. What is made from
 * something else, such as a machine from a template, is not read there.
 */
const readerOf = ({ name, op }: NamedAction) => {
  const readers = namedActions.filter(action => action.op.method === 'GET' && action.short)
  const above = readers
    .filter(({ op: { path } }) => op.path === path || (op.status !== 201 && op.path.startsWith(`${path}/`)))
    .toSorted((left, right) => right.op.path.length - left.op.path.length)
  return above[0] ?? readers.find(reader => reader.name === `${name.split('.')[0]}.get`)
}

const longestChange = 1_200

/** What a change answers with. The rest is there to be read, so that nobody repeats a change to see more of it. */
const changeAnswer = (action: NamedAction | undefined, result: unknown) => {
  if (isEmpty(result)) return 'Done.'
  // A change takes no `after`, so nothing may send the assistant there for the rest.
  const whole = readAnswer(result, { detail: 'full', limit: Infinity })
  const reader = action && !action.secret ? readerOf(action) : undefined
  if (whole.length <= longestChange || !reader?.short) return whole
  const short = [...identity, ...reader.short.filter(path => !identity.includes(path))]
  if (isEmpty(pick(result, short))) return whole
  return readAnswer(result, { detail: 'short', short, limit: Infinity, moreWith: reader.name })
}

const change = (
  { key, ...request }: Request & { key: string },
  tool: 'manage' | 'manage_irreversibly',
  call: RunningCall
) =>
  onceForKey(
    {
      tokenId: call.actor.tokenId,
      key,
      request: [tool, request],
      secret: actionByName.get(request.action)?.secret
    },
    async () => (await prepare(request, tool, call)).run()
  ).then(result => text(changeAnswer(actionByName.get(request.action), result)))

const changeInput = z.strictObject({
  action: textField(120),
  machine: textField().optional().describe('Name or id, where the action is about one.'),
  params: recordField(textField(255)).optional(),
  body: recordField(z.unknown()).optional(),
  key: keyField
})

export const manage = defineTool({
  name: 'manage',
  title: 'Manage Rebroid',
  description:
    'Runs an action that changes something, such as creating or starting a machine. Get what it takes from list_actions first.',
  input: changeInput,
  hints: { readOnly: false, idempotent: true },
  audit: auditedRequest,
  run: (request, call) => change(request, 'manage', call)
})

export const manageIrreversibly = defineTool({
  name: 'manage_irreversibly',
  title: 'Manage Rebroid, with loss of data',
  description:
    'Runs an action that can lose data for good, such as deleting a machine or a volume. Tell the person what will be lost first.',
  input: changeInput,
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: auditedRequest,
  run: (request, call) => change(request, 'manage_irreversibly', call)
})
