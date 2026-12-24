import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { AppsListBulkDialog } from '@/features/applications/list/components/apps-list-bulk-dialog'
import { AppsListItem } from '@/features/applications/list/components/apps-list-item'
import { useAppsListController } from '@/features/applications/list/components/use-apps-list-controller'
import { resolveDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { matchesInventory, type InventoryFilters, type InventoryKind } from '@/shared/model/machines/machine-inventory'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { DeviceGalleryTile } from '@/shared/ui/app-icon/device-gallery'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { managedDeviceAction, managedDeviceModel, packageMatch } from './managed-device-model'
import { ManagedDeviceRow } from './managed-device-row'
import type { getAppsListPageData } from '../pages/apps-list/page-data.server'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

export type ManagedInventory = Omit<
  Awaited<ReturnType<typeof getAppsListPageData>>,
  'apps' | 'orchestratorError' | 'appsLoadedAt'
> & {
  apps: AppGalleryItem[]
  orchestratorError: string | null
  appsLoadedAt?: number
}

/** Android devices Rebroid runs, as the machine list shows them. */
export function useManagedInventory(inventory: ManagedInventory, filters: InventoryFilters, mayAdd: boolean) {
  const t = useTranslations('machines')
  const statusLabel = useAppStatusLabel()
  const userId = inventory.currentOwnerUserId
  const inventoryFilter = useCallback(
    (app: AppGalleryItem) => matchesInventory(app, managedDeviceModel, filters, userId),
    [filters, userId]
  )
  const { allApps, visibleApps, contextValue, refreshManaged, managedUnavailable } = useAppsListController({
    ...inventory,
    yourApps: inventory.apps,
    inventoryFilter
  })
  const access = { userId, canStart: inventory.canStart }
  const matchText = (device: AppGalleryItem, query: string) => {
    const match = packageMatch(device, query)
    return match && t(`packageMatch.${match.field}`, match)
  }
  const kind: InventoryKind<AppGalleryItem> = {
    id: 'managed',
    model: managedDeviceModel,
    pageParam: 'page',
    shown: true,
    all: allApps,
    rows: visibleApps,
    failed: managedUnavailable,
    selectable: visibleApps.length > 0 && (inventory.canStart || inventory.canStop || inventory.canDelete),
    addTile: mayAdd ? { href: machineKinds.android.newHref, labelKey: 'android' } : undefined,
    detail: (device, query) => matchText(device, query) ?? statusLabel(device.status, device.lifecycleStage),
    ratio: (device, remembered) => resolveDeviceScreenRatio(remembered, device.displaySize),
    row: device => (
      <ManagedDeviceRow
        key={device.id}
        device={device}
        match={matchText(device, filters.query)}
        access={access}
        canDelete={inventory.canDelete}
        canStop={inventory.canStop}
        canClone={mayAdd}
      />
    ),
    tile: (device, identifier) => {
      const owned = device.ownerUserId === userId
      const primary = managedDeviceAction(device, access)
      const match = matchText(device, filters.query)
      return (
        <DeviceGalleryTile key={device.id}>
          <AppsListItem
            liveScreenHref={primary.action === 'openLiveScreen' ? primary.href : null}
            app={device}
            detail={
              identifier
                ? [device.apkLabel ?? device.apkPackageName, identifier].filter(Boolean).join(' · ')
                : undefined
            }
            showOwner={!owned}
            canClone={mayAdd && !owned}
            canStart={owned && inventory.canStart}
            canStop={owned && inventory.canStop}
            canDelete={inventory.canDelete}
            canViewSnapshot={owned && inventory.canViewSnapshots}
          />
          {match && (
            <p
              className='w-0 min-w-full truncate px-1.5 text-center text-xs text-foreground-muted'
              title={match}
            >
              {match}
            </p>
          )}
        </DeviceGalleryTile>
      )
    },
    dialogs: <AppsListBulkDialog />
  }
  return { kind, context: contextValue, refetch: refreshManaged }
}
