import type { ReactNode } from 'react'
import { externalDeviceModel } from './external-device-model'
import { managedDeviceModel } from './managed-device-model'
import { virtualMachineModel } from './virtual-machine-model'
import type { SearchArtwork } from '@/shared/contracts/workspace-search'
import type { MachineListItem } from '@/shared/model/machines/machine-list-item'
import type { Route } from 'next'

export type InventoryDevice = MachineListItem
type Kind = InventoryDevice['kind']

/** What the list asks of a machine itself. */
type InventoryModel<Device> = {
  href: (device: Device) => Route
  running: (device: Device) => boolean
  /** `status` is a choice of the status filter other than `all`. */
  matchesStatus: (device: Device, status: string) => boolean
  /** `search` is in lower case. */
  matchesSearch: (device: Device, search: string) => boolean
  /** A kind without hosts or tags leaves these out, and a host or tag filter hides it. */
  hostId?: (device: Device) => string
  tags?: (device: Device) => readonly string[]
  artwork: (device: Device) => SearchArtwork
  /** More words the page search finds the machine by. */
  keywords: (device: Device) => (string | null | undefined)[]
}
/** What each kind's hook hands the list: its machines and how to draw them. */
export type InventoryKind<Device> = {
  /** Whether the account can have machines of this kind here. */
  shown: boolean
  all: readonly Device[]
  /** What the filters leave of `all`. */
  rows: readonly Device[]
  failed: boolean
  /** Whether a bulk action can include any of `rows`. */
  selectable: boolean
  /** Where the tile that adds one leads, or null without that tile. */
  addHref: Route | null
  /** The line under a search result: the state, or what the search matched. */
  detail: (device: Device, query: string) => string
  /** The tile's screen shape, given the one its last preview had. */
  ratio: (device: Device, remembered: number | undefined) => number | undefined
  row: (device: Device) => ReactNode
  /** `identifier` tells apart machines that share a name. */
  tile: (device: Device, identifier: string | undefined) => ReactNode
  notices?: ReactNode
  dialogs?: ReactNode
}
export type InventoryKinds = { [K in Kind]: InventoryKind<Extract<InventoryDevice, { kind: K }>> }

const models: { [K in Kind]: InventoryModel<Extract<InventoryDevice, { kind: K }>> } = {
  managed: managedDeviceModel,
  external: externalDeviceModel,
  vm: virtualMachineModel
}
// The compiler cannot follow that a device and the entry of its own kind belong together.
export const modelOf = (device: InventoryDevice) => models[device.kind] as InventoryModel<InventoryDevice>
export const kindOf = (kinds: InventoryKinds, device: InventoryDevice) =>
  kinds[device.kind] as InventoryKind<InventoryDevice>

/** Filter and sort choices by id; the page labels them as `machines.filters.<filter>.<id>`. */
export const inventoryChoices = {
  source: ['all', 'managed', 'external', 'vm'],
  status: ['all', 'running', 'paused', 'stopped', 'working', 'error', 'ready', 'disconnected', 'verification'],
  owner: ['all', 'mine', 'others'],
  sort: ['smart', 'name', 'descending', 'running', 'recent'],
  view: ['gallery', 'list']
} as const
/** `smart` puts running devices first, then names, and lets the gallery fill row gaps around wide screens. */
export const defaultSort = 'smart'
export const isInventoryChoice = <Filter extends keyof typeof inventoryChoices>(
  filter: Filter,
  value: string
): value is (typeof inventoryChoices)[Filter][number] => (inventoryChoices[filter] as readonly string[]).includes(value)
export const readFilters = (params: Pick<URLSearchParams, 'get'>) => ({
  query: params.get('q')?.trim() ?? '',
  source: params.get('source') ?? 'all',
  status: params.get('status') ?? 'all',
  owner: params.get('owner') ?? 'all',
  /** A host id, or `all`. */
  host: params.get('host') ?? 'all',
  /** A tag, or `all`. */
  tag: params.get('tag') ?? 'all'
})
export type InventoryFilters = ReturnType<typeof readFilters>

export function matchesInventory(device: InventoryDevice, filters: InventoryFilters, userId: string) {
  const { source, status, owner, query, host, tag } = filters
  const model = modelOf(device)
  if (source !== 'all' && isInventoryChoice('source', source) && device.kind !== source) return false
  if ((owner === 'mine' || owner === 'others') && (device.ownerUserId === userId) !== (owner === 'mine')) return false
  if (host !== 'all' && model.hostId?.(device) !== host) return false
  if (tag !== 'all' && !model.tags?.(device).includes(tag)) return false
  if (status !== 'all' && isInventoryChoice('status', status) && !model.matchesStatus(device, status)) return false
  return !query || model.matchesSearch(device, query.toLocaleLowerCase())
}
export const sortInventory = (devices: InventoryDevice[], sort: string, openedAt: Record<string, number>) =>
  devices.toSorted((a, b) => {
    if (sort === 'recent') {
      const difference = (openedAt[b.id] ?? -1) - (openedAt[a.id] ?? -1)
      if (difference) return difference
    }
    if (sort === 'running' || sort === 'smart') {
      const difference = Number(modelOf(b).running(b)) - Number(modelOf(a).running(a))
      if (difference) return difference
    }
    const comparison =
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id)
    return sort === 'descending' ? -comparison : comparison
  })
