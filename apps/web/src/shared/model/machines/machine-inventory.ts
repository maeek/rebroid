import type { ReactNode } from 'react'
import { compareAppNames } from '@/shared/model/applications/app-sort'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { SearchArtwork } from '@/shared/contracts/workspace-search'
import type { Route } from 'next'

/** The kinds the Machines list can hold. `machines.source`, `sections`, `unavailable` and `filters.source` name each. */
const inventoryKindIds = ['managed', 'external', 'vm', 'container', 'remote'] as const
type InventoryKindId = (typeof inventoryKindIds)[number]

/** What the list knows of a machine of any kind. */
export type InventoryDevice = {
  kind: InventoryKindId
  id: string
  name: string
  ownerUserId: string | null
}

/**
 * What the list asks of a machine itself.
 *
 * This and `InventoryKind` declare methods, not function properties, so that one list can hold the kinds of different
 * devices. Call them only with a device of their own kind.
 */
export type InventoryModel<Device> = {
  href(device: Device): Route
  running(device: Device): boolean
  /** `status` is a choice of the status filter other than `all`. */
  matchesStatus(device: Device, status: string): boolean
  /** `search` is in lower case. */
  matchesSearch(device: Device, search: string): boolean
  /** A kind without hosts or tags leaves these out, and a host or tag filter hides it. */
  hostId?(device: Device): string
  tags?(device: Device): readonly string[]
  artwork(device: Device): SearchArtwork
  /** More words the page search finds the machine by. */
  keywords(device: Device): (string | null | undefined)[]
}

/** One filter or sort setting: the search parameter that holds it, and its choices by id. */
export type InventoryFilterDefinition = {
  label: string
  param: string
  value: string
  choices: Record<string, string>
}

/** What each kind's hook hands the list: its machines and how to draw them. */
export type InventoryKind<Device> = {
  id: InventoryKindId
  model: InventoryModel<Device>
  /** The search parameter that holds this kind's page in list view. */
  pageParam: string
  /** Whether the account can have machines of this kind here. */
  shown: boolean
  /** Its machines are not known yet. */
  pending?: boolean
  /** Its machines are from an earlier visit, and are being read again. */
  outdated?: boolean
  all: readonly Device[]
  /** What the filters leave of `all`. */
  rows: readonly Device[]
  failed: boolean
  /** Its part in the selection. A kind without one steps aside while machines are selected. */
  selection?: MachineSelectionPart
  /** Filters only this kind has. */
  filterDefinitions?: readonly InventoryFilterDefinition[]
  /** Choices of the status filter that need this kind to be shown. */
  statusChoices?: readonly InventoryChoice<'status'>[]
  /** The line under a search result: the state, or what the search matched. */
  detail(device: Device, query: string): string
  /** The tile's screen shape, given the one its last preview had. */
  ratio(device: Device, remembered: number | undefined): number | undefined
  row(device: Device): ReactNode
  /** `identifier` tells apart machines that share a name. */
  tile(device: Device, identifier: string | undefined): ReactNode
  notices?: ReactNode
  dialogs?: ReactNode
}

/** One selection across the kinds, by machine id. */
export type InventorySelection = {
  active: boolean
  ids: ReadonlySet<string>
  toggle: (id: string) => void
  /** Starts selecting, or goes on, with only these machines chosen. */
  start: (ids?: Iterable<string>) => void
  end: () => void
}

/** What can be done with several machines at once, in the order the menu shows it. */
export type BulkMachineActionId = 'start' | 'stop' | 'shutdown' | 'delete'

export type BulkMachineAction = {
  /** The chosen machines it applies to. */
  targets: readonly { id: string; name: string }[]
  /** The same machines as workflows name them, so that the question says when a run uses one. */
  machines?: readonly WorkflowMachineRef[]
  /** What it does to them, which the question before it says. A start asks nothing. */
  consequence?: string
  /** They are Android devices, and the question looks up what a stop does to the files of each. */
  asksStopImpact?: boolean
  /** Runs it at once and says what failed. Returns the ids of the machines it worked for. */
  run: () => Promise<ReadonlySet<string>>
}

/** What the page can do with the chosen machines of one kind. */
export type MachineSelectionPart = {
  /** A change of several of its machines runs. */
  working: boolean
  /** Only what the account may do with machines of the kind. */
  actions: Partial<Record<BulkMachineActionId, BulkMachineAction>>
}

/** The part of a kind, or nothing where the account can do nothing with several of its machines. */
export const machineSelectionPart = (part: MachineSelectionPart): MachineSelectionPart | undefined =>
  Object.values(part.actions).some(action => action !== undefined) ? part : undefined

/** How a machine takes part while machines are selected. One that cannot be chosen is `excluded`. */
export type MachineSelectionState = { selected: boolean; onToggle: () => void } | 'excluded'

/** What a tile or row of a kind shows of the selection, or nothing while no machines are selected. */
export const machineSelectionState = (
  selection: InventorySelection,
  part: MachineSelectionPart | undefined,
  id: string
): MachineSelectionState | undefined => {
  if (!selection.active) return undefined
  return part ? { selected: selection.ids.has(id), onToggle: () => selection.toggle(id) } : 'excluded'
}

/**
 * Filter and sort choices by id; the page labels them as `machines.filters.<filter>.<id>`. The choices of the `source`
 * filter are the ids of the kinds the page shows.
 */
export const inventoryChoices = {
  status: ['all', 'running', 'paused', 'stopped', 'working', 'error', 'ready', 'disconnected', 'verification'],
  owner: ['all', 'mine', 'others'],
  sort: ['smart', 'name', 'descending', 'running', 'recent'],
  view: ['gallery', 'list']
} as const
type InventoryChoice<Filter extends keyof typeof inventoryChoices> = (typeof inventoryChoices)[Filter][number]
/** `smart` puts running devices first, then names, and lets the gallery fill row gaps around wide screens. */
export const defaultSort = 'smart'
export const isInventoryChoice = <Filter extends keyof typeof inventoryChoices>(
  filter: Filter,
  value: string
): value is InventoryChoice<Filter> => (inventoryChoices[filter] as readonly string[]).includes(value)
const isInventoryKindId = (value: string): value is InventoryKindId =>
  (inventoryKindIds as readonly string[]).includes(value)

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

/** Whether the filters keep a machine; `model` is the one of its own kind. */
export function matchesInventory<Device extends InventoryDevice>(
  device: Device,
  model: InventoryModel<Device>,
  filters: InventoryFilters,
  userId: string
) {
  const { source, status, owner, query, host, tag } = filters
  if (isInventoryKindId(source) && device.kind !== source) return false
  if ((owner === 'mine' || owner === 'others') && (device.ownerUserId === userId) !== (owner === 'mine')) return false
  if (host !== 'all' && model.hostId?.(device) !== host) return false
  if (tag !== 'all' && !model.tags?.(device).includes(tag)) return false
  if (status !== 'all' && isInventoryChoice('status', status) && !model.matchesStatus(device, status)) return false
  return !query || model.matchesSearch(device, query.toLocaleLowerCase())
}

export const sortInventory = <Device extends Pick<InventoryDevice, 'id' | 'name'>>(
  devices: readonly Device[],
  sort: string,
  openedAt: Record<string, number>,
  isRunning: (device: Device) => boolean
) =>
  devices.toSorted((a, b) => {
    if (sort === 'recent') {
      const difference = (openedAt[b.id] ?? -1) - (openedAt[a.id] ?? -1)
      if (difference) return difference
    }
    if (sort === 'running' || sort === 'smart') {
      const difference = Number(isRunning(b)) - Number(isRunning(a))
      if (difference) return difference
    }
    const comparison = compareAppNames(a, b)
    return sort === 'descending' ? -comparison : comparison
  })
