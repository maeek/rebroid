import 'server-only'
import { getStoredAppIcon } from '@/server/app-icons/store'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { externalDevicesConfigured } from '@/server/orchestrator/external-devices/configured'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { getWebSettings } from '@/server/web-settings/store'
import { compareAppNames } from '@/shared/model/applications/app-sort'
import { getAppStatusKey, getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { parseContainerWorkspaceRecentId } from '@/shared/model/machines/container-workspace'
import { parseRemoteDesktopRecentId } from '@/shared/model/machines/remote-desktop'
import { isVirtualMachineRecentId } from '@/shared/model/machines/virtual-machine-links'
import { navigationAppsLimit } from '@/shared/model/recent-apps/recent-apps'
import { canAccessExternalDevices } from '@/shared/permissions/external-devices'
import { hasPermission } from '@/shared/permissions/permissions'
import { listRecentContainerWorkspaces } from './container-workspace-entries'
import { selectNavigationAppEntries, selectRecentlyOpenedAppEntries } from './navigation'
import { listRecentRemoteDesktops } from './remote-desktop-entries'
import { listDismissedRecentAppIds, listStoredRecentApps } from './store'
import { listRecentVirtualMachines } from './virtual-machine-entries'
import type { RecentApp } from '@/shared/contracts/recent-app'

const toRecentApp = async (
  app: Pick<RecentApp, 'id' | 'name' | 'displaySize'> & { currentStatus: RecentApp['status'] },
  openedAt: number,
  status: Pick<RecentApp, 'statusKey' | 'statusLabel'>
): Promise<RecentApp> => ({
  id: app.id,
  name: app.name,
  icon: await getStoredAppIcon(app.id),
  openedAt,
  status: app.currentStatus,
  ...status,
  displaySize: app.displaySize ?? null
})

/** Ids of the machines that are no devices, which the orchestrator's device catalog never sees. */
const isOtherMachineId = (id: string) =>
  isVirtualMachineRecentId(id) ||
  parseContainerWorkspaceRecentId(id) !== null ||
  parseRemoteDesktopRecentId(id) !== null

const listVisibleApps = async (recentOnly: boolean): Promise<RecentApp[]> => {
  const user = await getCurrentUserContext()
  const ownerUserId = user.isPlatformAdmin ? undefined : user.ownerUserId
  const stored = listStoredRecentApps(user.ownerUserId)
  const recent = stored.filter(visit => !isOtherMachineId(visit.id))
  if (recentOnly && stored.length === 0) return []

  const dismissedIds = recentOnly ? undefined : listDismissedRecentAppIds(user.ownerUserId)
  // Large dismissal histories fall back to the same narrow projection and local selection.
  const canExcludeUpstream = dismissedIds !== undefined && dismissedIds.size <= 512
  // An empty id list asks for every device, so a list of machines only skips the device catalog. While Android is
  // off there are no managed devices, and the orchestrator refuses the catalog.
  const skipCatalog = recentOnly && recent.length === 0
  const flags = skipCatalog ? null : await loadFeatureFlags()
  const apps =
    skipCatalog || !isFeatureEffective(flags, 'feature.android')
      ? []
      : await orchestratorAppCatalogClient.listApplicationNavigation({
          ...(ownerUserId && { ownerUserId }),
          applicationIds: recent.map(app => app.id),
          includeRunning: !recentOnly,
          ...(canExcludeUpstream && {
            excludeIds: [...dismissedIds].filter(id => !isOtherMachineId(id)),
            runningLimit: navigationAppsLimit,
            locale: Intl.Collator().resolvedOptions().locale
          })
        })
  const navigationApps = recentOnly
    ? selectRecentlyOpenedAppEntries(apps, recent)
    : selectNavigationAppEntries(
        apps.filter(app => !dismissedIds?.has(app.id)),
        recent
      )
  const otherOwnerIds = new Set<string>()
  for (const { app } of navigationApps) {
    if (app.ownerUserId && app.ownerUserId !== user.ownerUserId) otherOwnerIds.add(app.ownerUserId)
  }
  const ownerNames = getVisibleOwnerDisplayNames(user, [...otherOwnerIds])
  const canDelete = hasPermission(user.permissions, 'applications:delete')
  const deleteRemovesData = canDelete && navigationApps.length > 0 && (await getWebSettings()).removeDataOnDelete

  const entries = await Promise.all(
    navigationApps.map(async ({ app, openedAt }) => {
      const entry = await toRecentApp(app, openedAt, {
        statusKey: getAppStatusKey(app.currentStatus, app.lifecycleStage),
        statusLabel: getAppStatusLabel(app.currentStatus, app.lifecycleStage)
      })
      const isForeignOwned = user.isPlatformAdmin && app.ownerUserId !== user.ownerUserId
      return {
        ...entry,
        ownerDisplayName: isForeignOwned ? (getOwnerDisplayName(ownerNames, app.ownerUserId) ?? 'Unknown owner') : null,
        canStart: !isForeignOwned && hasPermission(user.permissions, 'applications:start'),
        canStop: app.ownerUserId === user.ownerUserId && hasPermission(user.permissions, 'applications:stop'),
        canDelete,
        deleteRemovesData,
        canClone: isForeignOwned && hasPermission(user.permissions, 'applications:create'),
        canViewSnapshot:
          app.ownerUserId === user.ownerUserId && hasPermission(user.permissions, 'applications:capture-screenshot')
      }
    })
  )
  const otherMachines = (
    await Promise.all([
      listRecentVirtualMachines(user, stored),
      listRecentContainerWorkspaces(user, stored),
      listRecentRemoteDesktops(user, stored)
    ])
  ).flat()
  const finish = (devices: RecentApp[]) => {
    const combined = [...devices, ...otherMachines]
    return (
      recentOnly
        ? combined.toSorted((left, right) => right.openedAt - left.openedAt)
        : combined.toSorted(
            (left, right) =>
              Number(right.status === 'running') - Number(left.status === 'running') || compareAppNames(left, right)
          )
    ).slice(0, navigationAppsLimit)
  }
  const managedIds = new Set(apps.map(app => app.id))
  const externalVisits = recent.filter(entry => !managedIds.has(entry.id) && !dismissedIds?.has(entry.id))
  if (!externalVisits.length || !externalDevicesConfigured() || !canAccessExternalDevices(user.permissions)) {
    return finish(entries)
  }
  if (!isFeatureEffective(flags ?? (await loadFeatureFlags()), 'feature.external-devices')) return finish(entries)

  const external = await externalDeviceClient
    .list({ userId: user.ownerUserId, administrator: user.isPlatformAdmin })
    .catch(() => [])
  const externalById = new Map(external.map(device => [device.id, device]))
  const externalEntries = externalVisits.flatMap(({ id, openedAt }): RecentApp[] => {
    const device = externalById.get(id)
    if (!device) return []
    return [
      {
        id,
        name: device.name,
        openedAt,
        href: externalDeviceHref(id),
        connectionHref: externalDeviceHref(id, 'connection'),
        statusLabel: null,
        kindLabel: device.transport === 'usb' ? 'External USB' : 'External TCP',
        external: { state: device.connection.state, transport: device.transport },
        displaySize: device.connection.displaySize ?? null
      }
    ]
  })
  return finish([...entries, ...externalEntries])
}

export const listVisibleRecentApps = () => listVisibleApps(false)

export const listRecentlyOpenedApps = () => listVisibleApps(true)
