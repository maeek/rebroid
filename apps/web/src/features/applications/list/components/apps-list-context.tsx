import { createContext, useContext } from 'react'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { AskedDeviceAction } from '@/shared/machine-actions/android/device-action-dialog'

export type PendingAppAction = AskedDeviceAction<AppGalleryItem>

export type AppsListContextValue = {
  /** A change of several devices runs. */
  isBulkWorking: boolean
  /** Asks before one device is stopped or deleted. */
  openPendingAppAction: (pendingAction: PendingAppAction) => void
  pendingAppAction: PendingAppAction | null
  closePendingAppAction: () => void
  confirmPendingAppAction: () => Promise<void>
  removeDataOnDelete: boolean
  startApp: (app: AppGalleryItem) => Promise<void>
}

const AppsListContext = createContext<AppsListContextValue | null>(null)

export const AppsListProvider = AppsListContext.Provider

export const useAppsListContext = () => {
  const context = useContext(AppsListContext)

  if (!context) {
    throw new Error('useAppsListContext must be used within AppsListProvider')
  }

  return context
}
