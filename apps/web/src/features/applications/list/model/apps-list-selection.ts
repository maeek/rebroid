import { isAppStartable } from '@/shared/model/applications/app-gallery-status'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

type AppsListBulkAction = 'stop' | 'delete'

export const deriveAppsListSelection = ({
  apps,
  selectedIds,
  currentOwnerUserId,
  canStart = false,
  canStop,
  canDelete,
  bulkAction
}: {
  apps: AppGalleryItem[]
  selectedIds: Set<string>
  currentOwnerUserId: string
  canStart?: boolean
  canStop: boolean
  canDelete: boolean
  bulkAction: AppsListBulkAction | null
}) => {
  const selectedApps = apps.filter(app => selectedIds.has(app.id))
  const stoppableSelectedApps = selectedApps.filter(
    app => canStop && app.ownerUserId === currentOwnerUserId && app.running && app.status !== 'removing'
  )
  const startableSelectedApps = selectedApps.filter(
    app => canStart && app.ownerUserId === currentOwnerUserId && !app.running && isAppStartable(app.status)
  )
  const deletableSelectedApps = selectedApps.filter(app => canDelete && app.status !== 'removing')
  const activeBulkApps = bulkAction === 'stop' ? stoppableSelectedApps : deletableSelectedApps

  return {
    activeBulkApps,
    allSelected: apps.length > 0 && selectedIds.size === apps.length,
    deletableSelectedApps,
    selectedApps,
    startableSelectedApps,
    stoppableSelectedApps
  }
}
