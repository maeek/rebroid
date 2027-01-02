import 'server-only'
import { withOperationActor, type OperationActor } from '@/server/auth/operation-actor'
import { logger } from '@/server/observability/logger'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { unavailableFor } from '@/server/public-api/action-access'
import { actionByName, type NamedAction } from '@/server/public-api/named-actions'
import { refOfEntry } from '@/server/public-api/steps/resources'
import { runnableWorkflow } from '@/shared/model/workflows/runnable-workflow'
import { hasPermission } from '@/shared/permissions/permissions'
import { readAll } from './act/read-all'
import type { WorkflowResource, WorkflowResources, WorkflowResourcesQuery } from '@/shared/contracts/workflow-resources'
import type { ManagedKind } from '@rebroid/core/automation/management/action'

/**
 * The objects that a step of a workflow can name, for the pickers of the editor. They come from the lists of the public
 * API, which know who can see what, so that a picker never shows more than the page of the object does.
 */

type Entry = Readonly<Record<string, unknown>>
type Params = Readonly<Record<string, string>>

const isRecord = (value: unknown): value is Entry =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (entry: Entry, ...keys: string[]) =>
  keys.map(key => entry[key]).find((value): value is string => typeof value === 'string' && value !== '')

const gib = 2 ** 30
const sizeOf = ({ sizeBytes, capacityBytes }: Entry) => {
  const bytes = sizeBytes ?? capacityBytes
  if (typeof bytes !== 'number') return undefined
  return bytes >= gib ? `${Number((bytes / gib).toFixed(1))} GiB` : `${Math.ceil(bytes / 2 ** 20)} MiB`
}

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(', ') || undefined

type Source = {
  /** The lists that have the objects, the best first. The first one that the account can read counts. */
  lists: readonly string[] | ((uses: string) => readonly string[])
  /** Where the list is in the answer. */
  key?: string
  /** The accounts of others are only for administrators. */
  ofEveryone?: true
  name?: (entry: Entry) => string | undefined
  detail?: (entry: Entry) => string | undefined
  at?: string
  group?: string
  only?: (entry: Entry, uses: string) => boolean
}

const templateSize = ({ summary }: Entry) => {
  if (!isRecord(summary)) return undefined
  const { vcpus, memoryMib } = summary
  return typeof vcpus === 'number' && typeof memoryMib === 'number'
    ? `${vcpus} vCPU, ${Number((memoryMib / 1024).toFixed(1))} GiB`
    : undefined
}

const firstName = ({ names }: Entry) =>
  Array.isArray(names) ? names.find((name): name is string => typeof name === 'string') : undefined

const isOfDocker = (uses: string) => uses.startsWith('rebroid.docker.')

/** The steps for the virtual machines of a host cannot use one that Rebroid only uses for its Docker. */
const hostFits = ({ virtualMachines, enabled }: Entry, uses: string) =>
  uses === '' ||
  uses.startsWith('rebroid.host.') ||
  isOfDocker(uses) ||
  (virtualMachines !== false && enabled !== false)

/** What stands on a host that has to be asked for it, below its storage pools or not. */
type OnHosts = 'host-network' | 'storage-pool' | 'storage-volume'

const sources: Record<Exclude<ManagedKind, OnHosts | 'guest-tools' | 'workflow'>, Source> = {
  'android-device': {
    lists: ['android.list'],
    detail: entry => text(entry, 'ownerDisplayName', 'apkPackageName')
  },
  'connected-phone': { lists: ['phone.list'], detail: entry => text(entry, 'transport')?.toUpperCase() },
  'virtual-machine': { lists: ['vm.list'], ofEveryone: true, group: 'hostName' },
  'container-workspace': {
    lists: ['workspace.list'],
    ofEveryone: true,
    detail: entry => text(entry, 'template')
  },
  'vm-template': {
    lists: ['vm.listTemplates'],
    detail: entry => joined(templateSize(entry), text(entry, 'description'))
  },
  'workspace-template': { lists: ['workspace.listTemplates'], detail: entry => text(entry, 'description') },
  'image-registry': { lists: ['workspace.listRegistries'], detail: entry => text(entry, 'url') },
  container: { lists: ['docker.listContainers'], detail: entry => text(entry, 'image'), group: 'hostName' },
  image: {
    lists: ['docker.listImages'],
    name: entry => firstName(entry) ?? text(entry, 'shortId'),
    detail: entry => joined(text(entry, 'shortId'), sizeOf(entry)),
    group: 'hostName'
  },
  network: { lists: ['docker.listNetworks'], detail: entry => text(entry, 'driver'), group: 'hostName' },
  volume: { lists: ['docker.listVolumes'], detail: entry => text(entry, 'project', 'driver'), group: 'hostName' },
  host: {
    lists: uses => (isOfDocker(uses) ? ['docker.listHosts'] : ['host.list', 'docker.listHosts']),
    only: hostFits
  },
  apk: {
    lists: uses =>
      /^rebroid\.apk\.(?:un)?block$/.test(uses) ? ['apk.review', 'apk.list'] : ['apk.list', 'apk.review'],
    name: entry => text(entry, 'displayName', 'originalName'),
    detail: entry => joined(text(entry, 'packageName'), sizeOf(entry)),
    at: 'createdAt'
  },
  'egress-gateway': {
    lists: ['egressGateway.list', 'android.listEgressGateways'],
    detail: entry => text(entry, 'containerName')
  },
  'remote-desktop': {
    lists: ['remote.list'],
    detail: entry => joined(text(entry, 'protocol')?.toUpperCase(), text(entry, 'host'))
  },
  schedule: { lists: ['schedule.list'] },
  webhook: { lists: ['webhook.list'] },
  shortcut: {
    lists: ['shortcut.list'],
    detail: entry => joined(text(entry, 'workflowName'), text(entry, 'targetName'))
  },
  user: {
    lists: ['user.list', 'vm.listOwners'],
    name: entry => text(entry, 'name', 'username'),
    detail: entry => text(entry, 'username')
  },
  group: { lists: ['group.list'], detail: entry => text(entry, 'description') },
  zone: { lists: ['zone.list'] },
  backup: {
    lists: ['backup.list'],
    key: 'files',
    name: entry => text(entry, 'fileName'),
    detail: sizeOf,
    at: 'createdAt'
  },
  'maintenance-task': { lists: ['maintenance.list'] },
  'alert-destination': {
    lists: uses =>
      uses.startsWith('rebroid.notification.')
        ? ['notification.listDestinations']
        : ['alertDestination.list', 'notification.listDestinations'],
    detail: entry => joined(text(entry, 'type'), text(entry, 'server'))
  },
  'ai-provider': { lists: ['platform.listAiProviders'], name: entry => text(entry, 'label') },
  job: {
    lists: ['job.list'],
    name: entry => text(entry, 'subject', 'taskName', 'kind'),
    detail: entry => joined(text(entry, 'hostName'), text(entry, 'id')?.slice(0, 8)),
    at: 'startedAt'
  }
}

/** The lists in an answer, which names its list after what it holds. */
const entriesOf = (answer: unknown, key?: string): Entry[] => {
  if (Array.isArray(answer)) return answer.filter(isRecord)
  if (!isRecord(answer)) return []
  const lists = key ? [answer[key]] : ['items', 'gateways', 'running', 'ended'].map(name => answer[name])
  return lists.flatMap(list => (Array.isArray(list) ? list.filter(isRecord) : []))
}

const isIncomplete = (answer: unknown) =>
  isRecord(answer) && Array.isArray(answer.unavailableHosts) && answer.unavailableHosts.length > 0

type Reading = { actor: OperationActor; signal: AbortSignal }

const read = (action: NamedAction, params: Params, query: Params, { actor, signal }: Reading) =>
  readAll(action, { params, query }, actor, signal)

const actionOf = (name: string) => {
  const action = actionByName.get(name)
  if (!action) throw new Error(`The public API has no action "${name}".`)
  return action
}

const unavailable = (reason: NonNullable<WorkflowResources['unavailable']>): WorkflowResources => ({
  items: [],
  unavailable: reason
})

/** The first of the lists that the account can read, or why it can read none. */
const firstReadable = async (names: readonly string[], actor: OperationActor) => {
  const features = await loadFeatureFlags()
  const actions = names.map(actionOf)
  const whyUnavailable = unavailableFor(actor, features)
  const reasons = actions.map(action => whyUnavailable(action)?.reason)
  const usable = reasons.indexOf(undefined)
  if (usable !== -1) return { action: actions[usable], reason: undefined }
  const [reason = 'permission'] = reasons
  return { action: undefined, reason: reason === 'limit' ? ('permission' as const) : reason }
}

const readList = async (kind: keyof typeof sources, uses: string, reading: Reading): Promise<WorkflowResources> => {
  const { lists, key, ofEveryone, at, group, only, ...source } = sources[kind]
  const { action, reason } = await firstReadable(typeof lists === 'function' ? lists(uses) : lists, reading.actor)
  if (!action) return unavailable(reason)
  const everyone: Params = ofEveryone && reading.actor.isPlatformAdmin ? { owner: 'all' } : {}
  const answer = await read(action, {}, everyone, reading)
  const items = entriesOf(answer, key)
    .filter(entry => !only || only(entry, uses))
    .flatMap((entry): WorkflowResource[] => {
      const ref = refOfEntry(kind, entry)
      const name = source.name?.(entry) ?? text(entry, 'name')
      const detail = source.detail?.(entry)
      const made = at && text(entry, at)
      const on = group && text(entry, group)
      return ref && name
        ? [
            {
              ref,
              name,
              ...(detail && detail !== name && { detail }),
              ...(made && { at: made }),
              ...(on && { group: on })
            }
          ]
        : []
    })
  return { items, ...(isIncomplete(answer) && { incomplete: true as const }) }
}

/** Asks several places at once. One that does not answer leaves its part out. */
const fromAll = async <Place>(
  places: readonly Place[],
  ask: (place: Place) => Promise<WorkflowResources>
): Promise<WorkflowResources> => {
  const answers = await Promise.allSettled(places.map(ask))
  const lost = answers.filter(answer => answer.status === 'rejected')
  if (lost.length > 0) logger.warn('automation.resources_incomplete', { places: places.length, lost: lost.length })
  const found = answers.flatMap(answer => (answer.status === 'fulfilled' ? [answer.value] : []))
  const incomplete = lost.length > 0 || found.some(part => part.incomplete)
  return { items: found.flatMap(({ items }) => items), ...(incomplete && { incomplete: true as const }) }
}

const inHost = async (
  list: string,
  key: string,
  kind: 'host-network' | 'storage-pool',
  host: WorkflowResource,
  reading: Reading
): Promise<WorkflowResources> => {
  const hostId = ('id' in host.ref && host.ref.id) || ''
  const answer = await read(actionOf(list), { hostId }, {}, reading)
  return {
    items: entriesOf(answer, key).flatMap(entry => {
      const ref = refOfEntry(kind, entry, { hostId })
      const name = text(entry, 'name')
      const detail = text(entry, 'bridge', 'path')
      return ref && name ? [{ ref, name, group: host.name, ...(detail && { detail }) }] : []
    })
  }
}

const volumesOf = async (pool: WorkflowResource, reading: Reading): Promise<WorkflowResources> => {
  if (!('id' in pool.ref && 'hostId' in pool.ref && pool.ref.id && pool.ref.hostId)) return { items: [] }
  const params = { hostId: pool.ref.hostId, poolUuid: pool.ref.id }
  const answer = await read(actionOf('storageVolume.list'), params, {}, reading)
  return {
    items: entriesOf(answer).flatMap(entry => {
      const ref = refOfEntry('storage-volume', entry, params)
      const name = text(entry, 'name')
      const detail = sizeOf(entry)
      return ref && name ? [{ ref, name, group: joined(pool.group, pool.name), ...(detail && { detail }) }] : []
    })
  }
}

/** What stands on the hosts is asked of each of them. */
const readOnHosts = async (kind: OnHosts, reading: Reading): Promise<WorkflowResources> => {
  const { reason } = await firstReadable(['hostNetwork.list'], reading.actor)
  if (reason) return unavailable(reason)
  const hosts = await readList('host', `rebroid.${kind}`, reading)
  if (kind === 'host-network')
    return fromAll(hosts.items, host => inHost('hostNetwork.list', 'networks', kind, host, reading))
  const pools = await fromAll(hosts.items, host => inHost('storagePool.list', 'pools', 'storage-pool', host, reading))
  if (kind === 'storage-pool') return pools
  const volumes = await fromAll(pools.items, pool => volumesOf(pool, reading))
  return pools.incomplete ? { ...volumes, incomplete: true } : volumes
}

type Machine = NonNullable<WorkflowResourcesQuery['machine']>

/** The discs that can go into a machine, without a look at the storage of its host. */
const toolsFor = async ({ hostId, uuid }: Machine, group: string | undefined, reading: Reading) => {
  const answer = await read(actionOf('vm.listGuestTools'), { hostId, uuid }, {}, reading)
  return {
    items: entriesOf(answer, 'tools').flatMap((entry): WorkflowResource[] => {
      const ref = refOfEntry('guest-tools', entry, { hostId })
      const name = text(entry, 'name')
      return ref && name ? [{ ref, name, ...(group && { group }) }] : []
    })
  }
}

/** Every machine of a host gets the same discs, so one of each is asked while the step does not say which it is. */
const readGuestTools = async (machine: Machine | undefined, reading: Reading): Promise<WorkflowResources> => {
  const { reason } = await firstReadable(['vm.listGuestTools'], reading.actor)
  if (reason) return unavailable(reason)
  if (machine) return toolsFor(machine, undefined, reading)
  const { items } = await readList('virtual-machine', '', reading)
  const oneOfEach = new Map(
    items.flatMap(({ ref, group }) => ('uuid' in ref ? [[ref.hostId, { machine: ref, group }] as const] : []))
  )
  return fromAll([...oneOfEach.values()], one => toolsFor(one.machine, one.group, reading))
}

const readWorkflows = async ({ actor }: Reading): Promise<WorkflowResources> => {
  if (!hasPermission(actor.permissions, 'automations:run')) return unavailable('permission')
  const workflows = await orchestratorAutomationsClient.listRunnableOptions(actor.ownerUserId)
  return {
    items: workflows.map(({ id, name, machineInputs, inputs = [], resourceInputs = [], configuredSecrets }) => ({
      ref: { id },
      name,
      runs: runnableWorkflow(
        [
          ...machineInputs.map(input => ({ ...input, required: true as const })),
          ...resourceInputs.map(input => ({ ...input, type: 'resource' as const })),
          ...inputs
        ],
        configuredSecrets
      )
    }))
  }
}

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** The newest of these is what people look for. */
const newestFirst: readonly ManagedKind[] = ['apk', 'backup', 'job']

const sorted = (kind: ManagedKind, items: readonly WorkflowResource[]) =>
  newestFirst.includes(kind)
    ? items.toSorted((left, right) => (right.at ?? '').localeCompare(left.at ?? ''))
    : items.toSorted(
        (left, right) => byName.compare(left.group ?? '', right.group ?? '') || byName.compare(left.name, right.name)
      )

/** The objects of a kind that the account can see, each as a step names it. */
export const readWorkflowResources = async (
  { kind, uses = '', machine }: WorkflowResourcesQuery,
  reading: Reading
): Promise<WorkflowResources> => {
  const ask = () => {
    switch (kind) {
      case 'workflow':
        return readWorkflows(reading)
      case 'guest-tools':
        return readGuestTools(machine, reading)
      case 'host-network':
      case 'storage-pool':
      case 'storage-volume':
        return readOnHosts(kind, reading)
      default:
        return readList(kind, uses, reading)
    }
  }
  const found = await withOperationActor(reading.actor, ask)
  return { ...found, items: sorted(kind, found.items) }
}
