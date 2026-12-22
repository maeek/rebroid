import { isAppInProgress, isAppStartable } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref, externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import {
  virtualMachineSearchText,
  type MachineListItem,
  type VirtualMachineListItem
} from '@/shared/model/machines/machine-list-item'
import { pagePath } from '@/shared/navigation/path'
import type { ExternalDevice, ExternalDeviceAvailability } from '@/shared/contracts/external-device'
import type { Route } from 'next'

export type InventoryDevice = MachineListItem
export type ExternalInventory = {
  devices: ExternalDevice[]
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  canPreview: boolean
  administrator: boolean
  userId: string
}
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
  /** A host id, or `all`. Only virtual machines have a host. */
  host: params.get('host') ?? 'all',
  /** A tag, or `all`. Only virtual machines have tags. */
  tag: params.get('tag') ?? 'all'
})
export const titleForDevice = (device: InventoryDevice) => {
  if (device.kind === 'vm') return device.href
  return device.kind === 'managed' ? appResourceHref(device.id) : externalDeviceHref(device.id)
}
const virtualMachineStatusMatches = (device: VirtualMachineListItem, filter: string) => {
  const { state } = device.machine
  if (filter === 'running') return state === 'running' || state === 'blocked'
  if (filter === 'paused') return state === 'paused' || state === 'suspended'
  if (filter === 'stopped') return state === 'shutoff'
  if (filter === 'working') return state === 'shutting-down'
  if (filter === 'error') return state === 'crashed'
  return false
}
const statusMatches = (device: InventoryDevice, filter: string) => {
  if (!isInventoryChoice('status', filter) || filter === 'all') return true
  if (device.kind === 'vm') return virtualMachineStatusMatches(device, filter)
  if (filter === 'paused') return false
  if (device.kind === 'managed')
    return filter === 'working' ? isAppInProgress(device.status, device.lifecycleStage) : device.status === filter
  const { state } = device.connection
  if (filter === 'working') return state === 'connecting'
  if (filter === 'disconnected') return state === 'disconnected' || state === 'offline'
  if (filter === 'verification') return state.startsWith('awaiting_')
  return state === filter
}
/** The APK field a search matched when the device name did not, such as its package name. */
export type PackageMatch = { field: 'apk' | 'package'; value: string }
export function packageMatch(device: InventoryDevice, query: string): PackageMatch | null {
  if (device.kind !== 'managed' || !query) return null
  const search = query.toLocaleLowerCase()
  if (device.name.toLocaleLowerCase().includes(search)) return null
  if (device.apkLabel?.toLocaleLowerCase().includes(search)) return { field: 'apk', value: device.apkLabel }
  if (device.apkPackageName?.toLocaleLowerCase().includes(search))
    return { field: 'package', value: device.apkPackageName }
  return null
}
export function matchesInventory(device: InventoryDevice, filters: ReturnType<typeof readFilters>, userId: string) {
  const { source, status, owner, query, host, tag } = filters
  if ((source === 'external' || source === 'managed' || source === 'vm') && device.kind !== source) return false
  if ((owner === 'mine' || owner === 'others') && (device.ownerUserId === userId) !== (owner === 'mine')) return false
  if (host !== 'all' && (device.kind !== 'vm' || device.machine.hostId !== host)) return false
  if (tag !== 'all' && (device.kind !== 'vm' || !device.machine.tags.includes(tag))) return false
  if (!statusMatches(device, status)) return false
  if (!query) return true
  const search = query.toLocaleLowerCase()
  if (device.kind === 'vm')
    return (
      virtualMachineSearchText(device).includes(search) ||
      !!device.ownerDisplayName?.toLocaleLowerCase().includes(search)
    )
  return (
    [device.name, device.id, device.kind === 'managed' ? device.ownerDisplayName : null].some(value =>
      value?.toLocaleLowerCase().includes(search)
    ) || !!packageMatch(device, query)
  )
}
/** A device's primary action; the page labels it as `machines.action.<action>`. */
export type DeviceActionId = 'details' | 'openLiveScreen' | 'start' | 'verify' | 'reconnect'
export function deviceAction(
  device: InventoryDevice,
  access: { userId: string; canStart: boolean; canEnroll: boolean; canConnect: boolean; externalEnabled: boolean }
): { action: DeviceActionId; href: Route | null } {
  const owned = device.ownerUserId === access.userId
  const detail = { action: 'details' as const, href: titleForDevice(device) }
  if (device.kind === 'vm') return detail
  if (device.kind === 'managed') {
    if (!owned || isAppInProgress(device.status, device.lifecycleStage)) return detail
    if (device.status === 'running' && device.lifecycleStage === 'ready')
      return { action: 'openLiveScreen', href: pagePath('/viewer/devices/[id]', { id: device.id }) }
    if (isAppStartable(device.status) && access.canStart) return { action: 'start', href: null }
    return detail
  }
  if (!owned || !access.externalEnabled) return detail
  const { state, attachmentId, attemptId } = device.connection
  if (state === 'ready' && attachmentId && access.canConnect)
    return { action: 'openLiveScreen', href: externalDeviceViewerHref(device.id, attachmentId) }
  if (state === 'awaiting_verification' && attemptId && access.canEnroll)
    return { action: 'verify', href: externalDeviceHref(device.id, 'connection') }
  if ((state === 'offline' || state === 'disconnected') && access.canConnect)
    return { action: 'reconnect', href: externalDeviceHref(device.id, 'connection') }
  return detail
}
