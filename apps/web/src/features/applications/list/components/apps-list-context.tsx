import { createContext, useContext } from 'react'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

export type BulkAction = 'stop' | 'delete'
/** Start runs at once; Stop and Delete ask first. */
export type BulkRunAction = BulkAction | 'start'
export type PendingAppAction = { action: BulkAction; app: AppGalleryItem }
/** What a running bulk action was confirmed for. The list itself changes while it runs. */
export type BulkRun = { apps: AppGalleryItem[]; removeDataOnDelete: boolean }

export type AppsListContextValue = {
  activeBulkApps: AppGalleryItem[]
  allSelected: boolean
  bulkAction: BulkAction | null
  bulkRun: BulkRun | null
  canStart: boolean
  canStop: boolean
  canDelete: boolean
  closeBulkAction: () => void
  confirmBulkAction: () => Promise<void>
  deleteApp: (app: AppGalleryItem) => Promise<void>
  deletableSelectedCount: number
  exitManageMode: () => void
  isBulkWorking: boolean
  isManaging: boolean
  openBulkAction: (action: BulkRunAction) => void
  openPendingAppAction: (pendingAction: PendingAppAction) => void
  pendingAppAction: PendingAppAction | null
  closePendingAppAction: () => void
  confirmPendingAppAction: () => Promise<void>
  removeDataOnDelete: boolean
  selectedIds: Set<string>
  selectionCount: number
  startApp: (app: AppGalleryItem) => Promise<void>
  startManaging: (initialId?: string) => void
  startableSelectedCount: number
  stopApp: (app: AppGalleryItem) => Promise<void>
  stoppableSelectedCount: number
  toggleSelected: (id: string) => void
  selectAll: () => void
  clearSelection: () => void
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
