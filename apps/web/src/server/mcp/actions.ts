import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { assistantActionsOf, hasScopesBesides } from '@/server/public-api/assistant-rule'
import { publicOperations } from '@/server/public-api/registry'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { assistantRule, featureOfRule } from '@/shared/model/settings/assistant-rules'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { actionAreas } from './action-areas'
import { closest } from './closest'
import { notation, signatureOf } from './signature'
import { defineTool, namesField, text, textField } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { AssistantAction } from '@/server/public-api/operation'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

export type Operation = (typeof publicOperations)[number]
export type NamedAction = AssistantAction & { name: string; op: Operation }

/** What the public API can do, under the names that assistants use. */
export const namedActions: readonly NamedAction[] = publicOperations.flatMap((op: Operation) =>
  assistantActionsOf(op).flatMap(action => (action.name ? [{ ...action, name: action.name, op }] : []))
)

const actionTools = ['read', 'manage', 'manage_irreversibly'] as const

/** The tool that runs an action. */
export const toolOf = ({ op, losesData }: NamedAction): (typeof actionTools)[number] => {
  if (op.method === 'GET') return 'read'
  return losesData ? 'manage_irreversibly' : 'manage'
}

/** Whether the token, its owner and the administrator allow the action. */
const mayUse = (actor: ApiTokenActor, action: NamedAction) => {
  const { scopes, isPlatformAdmin, permissions } = actor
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
    assistantMay(actor, rule)
  )
}

/** The actions that the token can use now. */
export const offeredActions = async (actor: ApiTokenActor) => {
  const features = await loadFeatureFlags()
  return namedActions.filter(action => {
    const feature = featureOfRule(action.rule)
    return (!feature || isFeatureEffective(features, feature)) && mayUse(actor, action)
  })
}

export type JsonSchema = z.core.JSONSchema.BaseSchema

const schemaOf = (schema: z.ZodType): JsonSchema => z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' })

const accepts = (schema: z.core.JSONSchema._JSONSchema | undefined, value: unknown) =>
  typeof schema === 'object' && (schema.const === value || Boolean(schema.enum?.includes(value as string)))

const without = (schema: JsonSchema, hides: (field: string) => boolean): JsonSchema => ({
  ...schema,
  properties: Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([field]) => !hides(field))),
  required: schema.required?.filter(field => !hides(field))
})

/** The body without what the name of the action already says. */
export const bodyOf = ({ op, when = {} }: NamedAction) => {
  if (!op.body) return undefined
  const fixed = Object.entries(when)
  let schema = schemaOf(op.body)
  const branches = (schema.oneOf ?? schema.anyOf)?.filter(
    (branch): branch is JsonSchema =>
      typeof branch === 'object' && fixed.every(([field, value]) => accepts(branch.properties?.[field], value))
  )
  if (fixed.length > 0 && branches?.length === 1) schema = { ...branches[0], $defs: schema.$defs }
  return schema.properties ? without(schema, field => field in when) : schema
}

/** What `read` has its own words for, so that they are the same for every list and log. */
const readsItself = new Set(['page', 'pageSize', 'search', 'tail', 'lines'])

/** What an action that reads can be asked besides, and how it is asked for a part. */
export const queryOf = ({ op }: NamedAction) => {
  const whole = op.query && schemaOf(op.query)
  if (!whole) return { own: {} }
  const filters = without(whole, field => readsItself.has(field))
  return {
    filters: Object.keys(filters.properties ?? {}).length > 0 ? filters : undefined,
    own: whole.properties ?? {}
  }
}

export const paramsOf = ({ path }: Operation) => Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => name)

const machinePaths: readonly { path: string; type: WorkflowTargetOffer; params: readonly string[] }[] = [
  { path: '/virtual-machines/{hostId}/{uuid}', type: 'virtual-machine', params: ['hostId', 'uuid'] },
  { path: '/apps/{id}', type: 'device', params: ['id'] },
  { path: '/devices/{id}', type: 'external-device', params: ['id'] },
  { path: '/container-workspaces/{id}', type: 'container-workspace', params: ['id'] }
]

/** The machine that an action is about, and the params that `machine` stands for. */
export const machineOf = ({ path }: Operation) =>
  machinePaths.find(({ path: machine }) => path === machine || path.startsWith(`${machine}/`))

/** What Docker finds by its name as well, which is all that the short lists show. */
const goesByName = /^\/docker\/hosts\/\{hostId\}\/(?:containers|networks|volumes)\/\{id\}/

const asSentence = (words: string) => (/[.!?:]$/.test(words) ? words : `${words}.`)

const describe = (action: NamedAction) => {
  const { op } = action
  const machine = machineOf(op)
  const params = paramsOf(op).filter(name => !machine?.params.includes(name))
  const { filters } = queryOf(action)
  const schema = bodyOf(action)
  const body = schema && signatureOf(schema)
  return [
    `${action.name} (${toolOf(action)}): ${[op.summary, op.description, action.description]
      .flatMap(words => (words ? [asSentence(words)] : []))
      .join(' ')}`,
    ...(machine ? ['machine: name or id'] : []),
    ...(params.length > 0
      ? [`params: { ${params.join(', ')} }${goesByName.test(op.path) ? ' // id: or its name' : ''}`]
      : []),
    ...(filters ? [`query: ${signatureOf(filters)}`] : []),
    ...(body && body !== '{}' ? [`body: ${body}`] : [])
  ].join('\n')
}

const areaOf = ({ name }: NamedAction) => name.slice(0, name.indexOf('.'))

const overview = (offered: readonly NamedAction[]) => {
  const counts = new Map<string, number>()
  for (const action of offered) counts.set(areaOf(action), (counts.get(areaOf(action)) ?? 0) + 1)
  return [
    'Ask with an area, or with a search over all of them.',
    ...Array.from(counts, ([area, count]) => `${area} (${count}): ${actionAreas[area]}`)
  ].join('\n')
}

/** Names with what they do, by the tool that runs them. Those of one operation, such as start and stop, share a line. */
const named = (actions: readonly NamedAction[]) =>
  actionTools
    .flatMap(tool => {
      const operations = Map.groupBy(
        actions.filter(action => toolOf(action) === tool),
        ({ op }) => op
      )
      const lines = Array.from(
        operations,
        ([{ summary }, own]) => `${own.map(({ name }) => name).join(', ')}: ${summary}`
      )
      return lines.length > 0 ? [`With ${tool}:`, ...lines] : []
    })
    .join('\n')

const unknownNames = (names: readonly string[], known: readonly string[], what: string) =>
  new PublicActionError(
    [
      `Not available to you: ${names.join(', ')}.`,
      ...names.flatMap(name => {
        const likely = closest(known, name)
        return likely.length > 0 ? [`The closest ${what}: ${likely.join(', ')}.`] : []
      })
    ].join(' '),
    { code: 'validation' }
  )

/** Refuses an action that the token cannot use, or that does not exist, with those that it may have meant. */
export const unknownAction = async (actor: ApiTokenActor, names: readonly string[]) =>
  unknownNames(
    names,
    (await offeredActions(actor)).map(({ name }) => name),
    'actions'
  )

export const listActions = defineTool({
  name: 'list_actions',
  title: 'List actions',
  description:
    'Finds what read and manage can do. Without input, the areas; with an area or a search, the actions; with names in `actions`, what each takes.',
  input: z.strictObject({
    area: textField().optional().describe('Such as vm.'),
    search: textField().optional().describe('Words in the name or the description.'),
    actions: namesField.optional()
  }),
  hints: { readOnly: true },
  run: async ({ area, search, actions }, { actor }) => {
    const offered = await offeredActions(actor)
    if (actions) {
      const missing = actions.filter(name => !offered.some(action => action.name === name))
      if (missing.length > 0) throw await unknownAction(actor, missing)
      const described = offered.filter(({ name }) => actions.includes(name)).map(describe)
      const usesMachine = described.some(words => /\bMachine\b/.test(words))
      return text(
        [notation + (usesMachine ? ' `Machine` is the name or id of a machine.' : ''), ...described].join('\n\n')
      )
    }
    if (!area && !search) return text(overview(offered))
    const areas = [...new Set(offered.map(areaOf))]
    if (area && !areas.includes(area)) throw unknownNames([area], areas, 'areas')
    const words = (search ?? '').toLowerCase().split(/\s+/)
    const found = offered.filter(action => {
      const about = [action.name, action.op.summary, action.op.description, action.description].join(' ').toLowerCase()
      return (!area || areaOf(action) === area) && words.every(word => about.includes(word))
    })
    if (found.length === 0) return text(`No action has these words. Areas: ${areas.join(', ')}.`)
    return text(named(found))
  }
})
