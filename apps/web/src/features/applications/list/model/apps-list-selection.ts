import { isAppStartable } from '@/shared/model/applications/app-gallery-status'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

/** The selected devices each bulk action applies to. Only an owner starts and stops a device. */
export const bulkDeviceTargets = ({
  apps,
  selectedIds,
  currentOwnerUserId,
  canStart,
  canStop,
  canDelete
}: {
  apps: readonly AppGalleryItem[]
  selectedIds: ReadonlySet<string>
  currentOwnerUserId: string
  canStart: boolean
  canStop: boolean
  canDelete: boolean
}) => {
  const selected = apps.filter(app => selectedIds.has(app.id))
  const owned = selected.filter(app => app.ownerUserId === currentOwnerUserId)
  return {
    start: owned.filter(app => canStart && !app.running && isAppStartable(app.status)),
    stop: owned.filter(app => canStop && app.running && app.status !== 'removing'),
    delete: selected.filter(app => canDelete && app.status !== 'removing')
  }
}
