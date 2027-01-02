import { managedKindTargets, type ManagedKind, type ManagedRef } from '@rebroid/core/automation/management/action'
import 'server-only'
import type { StepFieldFact } from '../operation'

/**
 * What the paths and the bodies of the public API name, so that a step of a workflow names an object and never an id.
 * The spec of the actions fails for an id that is in none of these lists.
 */

export type PathResource = {
  /** A path, or the start of one. */
  path: string
  /** What the field of a step is called. */
  field: string
  kind: ManagedKind
  /** The params that the object stands for. */
  params: readonly string[]
  /** The field of the body that is a part of its name. */
  body?: string
}

const volume = { field: 'volume', kind: 'storage-volume', params: ['hostId', 'poolUuid'], body: 'name' } as const

/** The longest path wins for the params that it has. */
export const pathResources: readonly PathResource[] = [
  { path: '/apps/{id}', field: 'machine', kind: 'android-device', params: ['id'] },
  { path: '/devices/{id}', field: 'machine', kind: 'connected-phone', params: ['id'] },
  {
    path: '/virtual-machines/{hostId}/{uuid}',
    field: 'machine',
    kind: 'virtual-machine',
    params: ['hostId', 'uuid']
  },
  { path: '/virtual-machine-templates/{id}', field: 'template', kind: 'vm-template', params: ['id'] },
  { path: '/container-workspaces/{id}', field: 'machine', kind: 'container-workspace', params: ['id'] },
  { path: '/container-workspaces/templates/{id}', field: 'template', kind: 'workspace-template', params: ['id'] },
  { path: '/container-workspaces/registries/{id}', field: 'registry', kind: 'image-registry', params: ['id'] },
  { path: '/remote-desktops/{id}', field: 'remoteDesktop', kind: 'remote-desktop', params: ['id'] },
  { path: '/docker/hosts/{hostId}', field: 'host', kind: 'host', params: ['hostId'] },
  { path: '/docker/hosts/{hostId}/containers/{id}', field: 'container', kind: 'container', params: ['hostId', 'id'] },
  { path: '/docker/hosts/{hostId}/container-jobs/{jobId}', field: 'job', kind: 'job', params: ['hostId', 'jobId'] },
  { path: '/docker/hosts/{hostId}/images/{id}', field: 'image', kind: 'image', params: ['hostId', 'id'] },
  { path: '/docker/hosts/{hostId}/networks/{id}', field: 'network', kind: 'network', params: ['hostId', 'id'] },
  {
    path: '/docker/hosts/{hostId}/networks/{id}/containers/{containerId}',
    field: 'container',
    kind: 'container',
    params: ['containerId']
  },
  { path: '/docker/hosts/{hostId}/volumes/{id}', field: 'volume', kind: 'volume', params: ['hostId', 'id'] },
  { path: '/docker/image-pulls/{jobId}', field: 'job', kind: 'job', params: ['jobId'] },
  { path: '/hosts/{hostId}', field: 'host', kind: 'host', params: ['hostId'] },
  { path: '/hosts/{hostId}/networks/{uuid}', field: 'network', kind: 'host-network', params: ['hostId', 'uuid'] },
  {
    path: '/hosts/{hostId}/storage-pools/{poolUuid}',
    field: 'pool',
    kind: 'storage-pool',
    params: ['hostId', 'poolUuid']
  },
  { path: '/hosts/{hostId}/storage-pools/{poolUuid}/volumes/delete', ...volume },
  { path: '/hosts/{hostId}/storage-pools/{poolUuid}/volumes/guest-tools', ...volume },
  { path: '/workflows/{id}', field: 'workflow', kind: 'workflow', params: ['id'] },
  { path: '/schedules/{id}', field: 'schedule', kind: 'schedule', params: ['id'] },
  { path: '/webhooks/{id}', field: 'webhook', kind: 'webhook', params: ['id'] },
  { path: '/shortcuts/{id}', field: 'shortcut', kind: 'shortcut', params: ['id'] },
  { path: '/users/{id}', field: 'user', kind: 'user', params: ['id'] },
  { path: '/groups/{id}', field: 'group', kind: 'group', params: ['id'] },
  { path: '/zones/{id}', field: 'zone', kind: 'zone', params: ['id'] },
  { path: '/platform/ai-providers/{id}', field: 'provider', kind: 'ai-provider', params: ['id'] },
  { path: '/platform/maintenance/{id}', field: 'task', kind: 'maintenance-task', params: ['id'] },
  { path: '/platform/jobs/{id}', field: 'job', kind: 'job', params: ['id'] },
  { path: '/platform/backups/{fileName}', field: 'backup', kind: 'backup', params: ['fileName'] },
  { path: '/platform/backups/jobs/{id}', field: 'job', kind: 'job', params: ['id'] },
  {
    path: '/platform/alerts/destinations/{id}',
    field: 'destination',
    kind: 'alert-destination',
    params: ['id']
  },
  { path: '/notification-destinations/{id}', field: 'destination', kind: 'alert-destination', params: ['id'] },
  { path: '/egress-gateways/{id}', field: 'gateway', kind: 'egress-gateway', params: ['id'] },
  { path: '/image-builds/{id}', field: 'job', kind: 'job', params: ['id'] }
]

/** Params that are a name or a number inside an object that another param names. */
export const plainParams: ReadonlySet<string> = new Set(['name', 'disk', 'listenerId', 'androidVersion'])

type NamedField = { fact: StepFieldFact; field?: string }

/** What a field of a body or a query names, wherever it is. A step calls it what the object is, and not its id. */
export const namedFields: Readonly<Record<string, NamedField>> = {
  hostId: { fact: 'host', field: 'host' },
  agentId: { fact: 'host', field: 'agent' },
  ownerUserId: { fact: 'user', field: 'owner' },
  uploadedApkId: { fact: 'apk', field: 'apk' },
  gatewayId: { fact: 'egress-gateway', field: 'gateway' },
  egressGatewayId: { fact: 'egress-gateway', field: 'egressGateway' },
  ids: { fact: 'apk', field: 'apks' },
  groupId: { fact: 'group', field: 'group' },
  groupIds: { fact: 'group', field: 'groups' },
  userIds: { fact: 'user', field: 'users' },
  hostIds: { fact: 'host', field: 'hosts' },
  servers: { fact: 'host' },
  zoneIds: { fact: 'zone', field: 'zones' },
  automationId: { fact: 'workflow', field: 'workflow' },
  workflowId: { fact: 'workflow', field: 'workflow' },
  containerId: { fact: 'container', field: 'container' },
  templateId: { fact: 'workspace-template', field: 'template' },
  volumeNames: { fact: 'volume', field: 'volumes' },
  // The machine is in `target`, whatever it is.
  targetDeviceId: { fact: 'left-out' },
  // Values of secrets are only ever written in the console.
  secretChanges: { fact: 'left-out' },
  target: { fact: 'written' },
  password: { fact: 'secret' },
  passphrase: { fact: 'secret' }
}

/** What the engine of Rebroid's own server is called where a ref names no host. */
const ownHost = 'local'

const isOfDocker = (kind: ManagedKind) => ['container', 'image', 'network', 'volume', 'job'].includes(kind)

const idOf = (ref: ManagedRef) => {
  if ('uuid' in ref) return ref.uuid
  return 'name' in ref ? ref.name : ref.id
}

/** The host that an object is on. Undefined for one that no host has, or that does not say which. */
export const hostOfRef = (kind: ManagedKind, ref: ManagedRef) => {
  if ('hostId' in ref && ref.hostId) return ref.hostId
  return isOfDocker(kind) && kind !== 'job' ? ownHost : undefined
}

/** What the params of a path are for an object. Undefined for one that they cannot name. */
export const paramsOfRef = ({ kind, params, body }: PathResource, ref: ManagedRef) => {
  const hostId = 'hostId' in ref && ref.hostId ? ref.hostId : undefined
  const id = idOf(ref)
  const [pool, ...name] = body ? id.split('/') : [id]
  const values = Object.fromEntries(
    params.map(param => {
      if (param !== 'hostId') return [param, pool]
      if (kind === 'host') return [param, id]
      return [param, hostId ?? (isOfDocker(kind) ? ownHost : undefined)]
    })
  )
  const inBody = body && { [body]: name.join('/') || undefined }
  return { params: values, body: inBody ?? {} }
}

/** What a field of a body takes for an object. */
export const valueOfRef = (ref: ManagedRef) => idOf(ref)

type Entry = Readonly<Record<string, unknown>>

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * The ref of an object in an answer, for a later step to name it. A container is known by its name, because an update
 * gives it another id. `given` has the params of the operation, which an entry of a list may leave out.
 */
export const refOfEntry = (
  kind: ManagedKind,
  entry: Entry,
  given: Readonly<Record<string, string>> = {}
): ManagedRef | undefined => {
  const { target } = entry
  // A schedule or a shortcut has a target too, which is not what it is called by.
  if (managedKindTargets[kind] && typeof target === 'object' && target !== null) return target as ManagedRef
  const own = textOf(entry.id) ?? textOf(entry.uuid)
  const name = textOf(entry.name)
  const hostId = textOf(entry.hostId) ?? given.hostId
  const onHost = (id: string | undefined): ManagedRef | undefined =>
    id === undefined ? undefined : { id, ...(hostId && { hostId }) }
  switch (kind) {
    case 'android-device':
    case 'connected-phone':
      return own === undefined ? undefined : { kind: 'device', id: own }
    case 'container':
    case 'volume':
      return onHost(name ?? own)
    case 'backup': {
      const id = textOf(entry.fileName)
      return id === undefined ? undefined : { id }
    }
    case 'storage-volume':
      return given.poolUuid && name ? onHost(`${given.poolUuid}/${name}`) : undefined
    case 'image':
    case 'network':
    case 'host-network':
    case 'storage-pool':
    case 'guest-tools':
      return onHost(own)
    default:
      return own === undefined ? undefined : { id: own }
  }
}
