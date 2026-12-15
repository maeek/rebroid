import { isAppStartable } from '@/shared/model/applications/app-gallery-status'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { useTranslations } from 'next-intl'

type AppsListBulkAction = 'stop' | 'delete'

type AppsListOperationToast = {
  title: string
  description?: string
  variant?: 'danger'
}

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

export const fulfilledBulkDeleteAppIds = (results: PromiseSettledResult<string>[]) =>
  results
    .filter((result): result is PromiseFulfilledResult<string> => result.status === 'fulfilled')
    .map(result => result.value)

/** Translates the bulk result toasts (`applications.list.bulkResult`). */
export type BulkResultTranslator = ReturnType<typeof useTranslations<'applications.list.bulkResult'>>

const summarize = (t: BulkResultTranslator, action: 'start' | 'stop' | 'delete', failedCount: number) =>
  failedCount > 0
    ? {
        title: t(`${action}.failedTitle`),
        description: t(`${action}.failedDescription`, { count: failedCount }),
        variant: 'danger' as const
      }
    : { title: t(`${action}.requested`) }

export const summarizeBulkStopAppsResult = (
  t: BulkResultTranslator,
  results: PromiseSettledResult<unknown>[]
): AppsListOperationToast => summarize(t, 'stop', results.filter(result => result.status === 'rejected').length)

export const summarizeBulkStartAppsResult = (
  t: BulkResultTranslator,
  results: PromiseSettledResult<unknown>[]
): AppsListOperationToast => summarize(t, 'start', results.filter(result => result.status === 'rejected').length)

export const summarizeBulkDeleteAppsResult = (
  t: BulkResultTranslator,
  results: PromiseSettledResult<unknown>[],
  removedIds: string[]
): AppsListOperationToast => summarize(t, 'delete', results.length - removedIds.length)
