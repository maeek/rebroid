import { managedDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { isAppInProgress, isAppStartable } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { pagePath } from '@/shared/navigation/path'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { InventoryModel } from '@/shared/model/machines/machine-inventory'

/** The APK field a search matched when the device name did not, such as its package name. */
export function packageMatch(device: AppGalleryItem, query: string) {
  if (!query) return null
  const search = query.toLocaleLowerCase()
  if (device.name.toLocaleLowerCase().includes(search)) return null
  if (device.apkLabel?.toLocaleLowerCase().includes(search)) return { field: 'apk' as const, value: device.apkLabel }
  if (device.apkPackageName?.toLocaleLowerCase().includes(search))
    return { field: 'package' as const, value: device.apkPackageName }
  return null
}

/** What the list asks of an Android device Rebroid runs. */
export const managedDeviceModel: InventoryModel<AppGalleryItem> = {
  href: device => appResourceHref(device.id),
  running: device => device.running,
  matchesStatus: (device, status) =>
    status === 'working' ? isAppInProgress(device.status, device.lifecycleStage) : device.status === status,
  matchesSearch: (device, search) =>
    [device.name, device.id, device.ownerDisplayName].some(value => value?.toLocaleLowerCase().includes(search)) ||
    !!packageMatch(device, search),
  artwork: device => managedDeviceSearchArtwork(device.icon),
  keywords: device => [device.apkLabel, device.apkPackageName, device.ownerDisplayName]
}

/** A device's primary action; the page labels it as `machines.action.<action>`. */
export function managedDeviceAction(device: AppGalleryItem, access: { userId: string; canStart: boolean }) {
  const detail = { action: 'details' as const, href: managedDeviceModel.href(device) }
  if (device.ownerUserId !== access.userId || isAppInProgress(device.status, device.lifecycleStage)) return detail
  if (device.status === 'running' && device.lifecycleStage === 'ready')
    return { action: 'openLiveScreen' as const, href: pagePath('/viewer/devices/[id]', { id: device.id }) }
  if (isAppStartable(device.status) && access.canStart) return { action: 'start' as const, href: null }
  return detail
}
