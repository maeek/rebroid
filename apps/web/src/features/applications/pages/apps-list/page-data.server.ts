import { unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { toActionError } from '@/server/actions/safe-action'
import { getStoredAppIcons } from '@/server/app-icons/store'
import { getRequestId } from '@/server/observability/request-id'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'

/** With Android turned off there are no managed devices to list, and nobody may create or run one. */
export const getAppsListPageData = async () => {
  const initialSettingsPromise = getServerOrchestratorUiSettings()
  const [user, flags] = await Promise.all([getCurrentUserContext(), loadFeatureFlags()])
  const androidEnabled = isFeatureEffective(flags, 'feature.android')
  const can = (permission: PermissionId) => androidEnabled && hasPermission(user.permissions, permission)
  const readGallery = async () => {
    if (androidEnabled) return listApplicationGallery(user)
    const android = flags?.features.find(feature => feature.key === 'feature.android')
    // Nobody turned Android off, so an empty list would say that the devices are gone.
    if (android?.enabled && !android.supported) throw new Error('Android is on but not supported here.')
    return []
  }
  const appsPromise = readGallery()
    .then(async rows => {
      const icons = await getStoredAppIcons(rows.map(row => row.id))
      return {
        apps: rows.map(row => ({ ...toAppGalleryItem(row), icon: icons.get(row.id) ?? null })),
        appsLoadedAt: Date.now(),
        orchestratorError: null
      }
    })
    .catch(async error => {
      unstable_rethrow(error)
      const t = await getTranslations('applications.appsListPage')
      const failure = toActionError(error, await getRequestId(), t('loadFailed'))
      if (failure.code === 'unauthenticated' || failure.code === 'forbidden') throw error
      return {
        apps: [],
        appsLoadedAt: undefined,
        orchestratorError: t('loadFailedWithReference', { message: failure.message, requestId: failure.requestId })
      }
    })
  const [initialSettings, gallery] = await Promise.all([initialSettingsPromise, appsPromise])

  return {
    ...gallery,
    androidEnabled,
    canCreate: can('applications:create'),
    canStart: can('applications:start'),
    canStop: can('applications:stop'),
    canDelete: can('applications:delete'),
    canViewSnapshots: can('applications:capture-screenshot'),
    canFilterByOwner: user.isPlatformAdmin,
    currentOwnerUserId: user.ownerUserId,
    initialSettings
  }
}
