import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { AppsListActionDialog } from '@/features/applications/list/components/apps-list-action-dialog'
import { useAppsListController } from '@/features/applications/list/components/use-apps-list-controller'
import { resolveDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import {
  machineSelectionState,
  matchesInventory,
  type InventoryFilters,
  type InventoryKind,
  type InventorySelection
} from '@/shared/model/machines/machine-inventory'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { DeviceGalleryTile } from '@/shared/ui/app-icon/device-gallery'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { managedDeviceModel, packageMatch } from './managed-device-model'
import { ManagedDeviceRow } from './managed-device-row'
import { ManagedDeviceTile } from './managed-device-tile'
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

/** Before the devices are read nobody may do anything with them. */
const unread: ManagedInventory = {
  apps: [],
  orchestratorError: null,
  androidEnabled: false,
  canStart: false,
  canStop: false,
  canDelete: false,
  canViewSnapshots: false,
  canFilterByOwner: false,
  currentOwnerUserId: '',
  initialSettings: defaultOrchestratorUiSettings
}

/** Android devices Rebroid runs, as the machine list shows them. */
export function useManagedInventory({
  inventory: read,
  filters,
  mayAdd,
  selection
}: {
  /** Undefined until it is read. */
  inventory: ManagedInventory | undefined
  filters: InventoryFilters
  mayAdd: boolean
  selection: InventorySelection
}) {
  const inventory = read ?? unread
  const t = useTranslations('machines')
  const statusLabel = useAppStatusLabel()
  const userId = inventory.currentOwnerUserId
  const inventoryFilter = useCallback(
    (app: AppGalleryItem) => matchesInventory(app, managedDeviceModel, filters, userId),
    [filters, userId]
  )
  const { allApps, visibleApps, selectionPart, contextValue, refreshManaged, managedUnavailable } =
    useAppsListController({
      ...inventory,
      yourApps: inventory.apps,
      inventoryFilter,
      selection
    })
  const { canStart, canStop, canDelete } = inventory
  const access = { userId, canStart, canStop, canDelete, canClone: mayAdd }
  const matchText = (device: AppGalleryItem, query: string) => {
    const match = packageMatch(device, query)
    return match && t(`packageMatch.${match.field}`, match)
  }
  const kind: InventoryKind<AppGalleryItem> = {
    id: 'managed',
    model: managedDeviceModel,
    pageParam: 'page',
    shown: read !== undefined,
    pending: read === undefined,
    all: allApps,
    rows: visibleApps,
    failed: managedUnavailable,
    selection: selectionPart,
    detail: (device, query) => matchText(device, query) ?? statusLabel(device.status, device.lifecycleStage),
    ratio: (device, remembered) => resolveDeviceScreenRatio(remembered, device.displaySize),
    row: device => (
      <ManagedDeviceRow
        key={device.id}
        device={device}
        match={matchText(device, filters.query)}
        access={access}
        selection={machineSelectionState(selection, selectionPart, device.id)}
        selectionDisabled={contextValue.isBulkWorking}
      />
    ),
    tile: (device, identifier) => {
      const match = matchText(device, filters.query)
      return (
        <DeviceGalleryTile key={device.id}>
          <ManagedDeviceTile
            device={device}
            identifier={identifier}
            access={access}
            canViewSnapshot={device.ownerUserId === userId && inventory.canViewSnapshots}
            selection={machineSelectionState(selection, selectionPart, device.id)}
            selectionDisabled={contextValue.isBulkWorking}
            onSelect={selectionPart && (() => selection.start([device.id]))}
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
    dialogs: <AppsListActionDialog />
  }
  return { kind, context: contextValue, refetch: refreshManaged }
}
