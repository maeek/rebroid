import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViewerHref
} from '@/shared/model/applications/external-device-links'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { ExternalDevice, ExternalDeviceAvailability } from '@/shared/contracts/external-device'

export type InventoryDevice = AppGalleryItem | ExternalDevice
export type ExternalInventory = {
  devices: ExternalDevice[]
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  canPreview: boolean
  administrator: boolean
  userId: string
}
export const managementLabels = { managed: 'Virtual device', external: 'External' } as const
export const sourceOptions = { all: 'All sources', ...managementLabels }
export const statusOptions = {
  all: 'All statuses',
  running: 'Running',
  stopped: 'Stopped',
  working: 'In progress',
  error: 'Needs attention',
  ready: 'Verified and connected',
  disconnected: 'Disconnected',
  verification: 'Verification required'
}
export const ownershipOptions = { all: 'All owners', mine: 'Owned by me', others: 'Owned by others' }
/** `smart` puts running devices first, then names, and lets the gallery fill row gaps around wide screens. */
export const defaultSort = 'smart'
export const sortOptions = {
  smart: 'Smart',
  name: 'Name A–Z',
  descending: 'Name Z–A',
  running: 'Running first',
  recent: 'Recently opened'
}
export const readFilters = (params: Pick<URLSearchParams, 'get'>) => ({
  query: params.get('q')?.trim() ?? '',
  source: params.get('source') ?? 'all',
  status: params.get('status') ?? 'all',
  owner: params.get('owner') ?? 'all'
})
export const titleForDevice = (device: InventoryDevice) =>
  device.kind === 'managed' ? appResourceHref(device.id) : externalDeviceHref(device.id)
export const statusForDevice = (device: InventoryDevice) =>
  device.kind === 'managed'
    ? getAppStatusLabel(device.status, device.lifecycleStage)
    : externalDeviceStatusLabel[device.connection.state]
const statusMatches = (device: InventoryDevice, filter: string) => {
  if (!Object.hasOwn(statusOptions, filter) || filter === 'all') return true
  if (device.kind === 'managed')
    return filter === 'working' ? isAppInProgress(device.status, device.lifecycleStage) : device.status === filter
  const { state } = device.connection
  if (filter === 'working') return state === 'connecting'
  if (filter === 'disconnected') return state === 'disconnected' || state === 'offline'
  if (filter === 'verification') return state.startsWith('awaiting_')
  return state === filter
}
export function packageMatch(device: InventoryDevice, query: string) {
  if (device.kind !== 'managed' || !query) return null
  const search = query.toLocaleLowerCase()
  if (device.name.toLocaleLowerCase().includes(search)) return null
  if (device.apkLabel?.toLocaleLowerCase().includes(search)) return `APK · ${device.apkLabel}`
  if (device.apkPackageName?.toLocaleLowerCase().includes(search)) return `Package · ${device.apkPackageName}`
  return null
}
export function matchesInventory(device: InventoryDevice, filters: ReturnType<typeof readFilters>, userId: string) {
  const { source, status, owner, query } = filters
  if ((source === 'external' || source === 'managed') && device.kind !== source) return false
  if ((owner === 'mine' || owner === 'others') && (device.ownerUserId === userId) !== (owner === 'mine')) return false
  if (!statusMatches(device, status)) return false
  return (
    !query ||
    [device.name, device.id, device.kind === 'managed' ? device.ownerDisplayName : null].some(value =>
      value?.toLocaleLowerCase().includes(query.toLocaleLowerCase())
    ) ||
    !!packageMatch(device, query)
  )
}
export function deviceAction(
  device: InventoryDevice,
  access: { userId: string; canStart: boolean; canEnroll: boolean; canConnect: boolean; externalEnabled: boolean }
) {
  const owned = device.ownerUserId === access.userId
  const detail = { label: 'View details', href: titleForDevice(device) }
  if (device.kind === 'managed') {
    if (!owned || isAppInProgress(device.status, device.lifecycleStage)) return detail
    if (device.status === 'running' && device.lifecycleStage === 'ready')
      return { label: 'Open live screen', href: `/viewer/devices/${encodeURIComponent(device.id)}` }
    if ((device.status === 'stopped' || device.status === 'error') && access.canStart)
      return { label: 'Start', href: null }
    return detail
  }
  if (!owned || !access.externalEnabled) return detail
  const { state, attachmentId, attemptId } = device.connection
  if (state === 'ready' && attachmentId && access.canConnect)
    return { label: 'Open live screen', href: externalDeviceViewerHref(device.id, attachmentId) }
  if (state === 'awaiting_verification' && attemptId && access.canEnroll)
    return { label: 'Verify device', href: externalDeviceHref(device.id, 'connection') }
  if ((state === 'offline' || state === 'disconnected') && access.canConnect)
    return { label: 'Reconnect', href: externalDeviceHref(device.id, 'connection') }
  return detail
}
export function addDeviceAction(canCreate: boolean, canEnroll: boolean) {
  if (canCreate && canEnroll) return { label: 'Add device', href: '/devices/new' }
  if (canCreate) return { label: 'Create virtual device', href: '/devices/new?kind=managed' }
  if (canEnroll) return { label: 'Connect existing device', href: '/devices/new?kind=external' }
  return null
}
