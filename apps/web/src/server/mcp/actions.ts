import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { whyUnavailable } from '@/server/public-api/action-access'
import { hasScopesBesides } from '@/server/public-api/assistant-rule'
import {
  bodyOf,
  namedActions,
  paramsOf,
  schemaOf,
  without,
  type NamedAction,
  type Operation
} from '@/server/public-api/named-actions'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { actionAreas } from './action-areas'
import { closest } from './closest'
import { notation, signatureOf } from './signature'
import { defineTool, namesField, text, textField } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

const actionTools = ['read', 'manage', 'manage_irreversibly'] as const

/** The tool that runs an action. */
export const toolOf = ({ op, losesData }: NamedAction): (typeof actionTools)[number] => {
  if (op.method === 'GET') return 'read'
  return losesData ? 'manage_irreversibly' : 'manage'
}

/** The actions that the token can use now. */
export const offeredActions = async (actor: ApiTokenActor) => {
  const features = await loadFeatureFlags()
  const { scopes, isPlatformAdmin } = actor
  const given = personalTokenScopeOptions(isPlatformAdmin)
  return namedActions.filter(
    action =>
      scopes.includes(action.op.scope) &&
      hasScopesBesides(scopes, action.op) &&
      given.includes(action.op.scope) &&
      !whyUnavailable(actor, action, features)
  )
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
