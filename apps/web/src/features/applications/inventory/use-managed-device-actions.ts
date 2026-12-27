import { useAppsListContext } from '@/features/applications/list/components/apps-list-context'
import { useDeviceActionGroups } from '@/shared/machine-actions/android/use-device-action-groups'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { managedDeviceAction } from './managed-device-model'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

/** What the account may do with the devices of the list. Only an owner starts, stops and watches a device. */
export type ManagedDeviceAccess = {
  userId: string
  canStart: boolean
  canStop: boolean
  canDelete: boolean
  canClone: boolean
}

/** The menu of a device in the list. */
export const useManagedDeviceActions = (device: AppGalleryItem, access: ManagedDeviceAccess) => {
  const { isBulkWorking, openPendingAppAction, startApp } = useAppsListContext()
  const groupsOf = useDeviceActionGroups()
  const owned = device.ownerUserId === access.userId
  const start = owned && access.canStart && !device.running ? () => void startApp(device) : undefined
  const stop =
    owned && access.canStop && device.running ? () => openPendingAppAction({ action: 'stop', device }) : undefined
  return {
    start,
    stop,
    busy: isAppInProgress(device.status, device.lifecycleStage) || isBulkWorking,
    groups: groupsOf(device, {
      liveScreen: managedDeviceAction(device, access).action === 'openLiveScreen',
      canClone: access.canClone && !owned,
      busy: isAppInProgress(device.status, device.lifecycleStage),
      locked: isBulkWorking,
      start,
      stop,
      remove: access.canDelete ? () => openPendingAppAction({ action: 'delete', device }) : undefined
    })
  }
}
