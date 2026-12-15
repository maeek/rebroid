import { unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { toActionError } from '@/server/actions/safe-action'
import { getStoredAppIcons } from '@/server/app-icons/store'
import { getRequestId } from '@/server/observability/request-id'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { getServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { hasPermission } from '@/shared/permissions/permissions'

export const getAppsListPageData = async () => {
  const initialSettingsPromise = getServerOrchestratorUiSettings()
  const user = await getCurrentUserContext()
  const appsPromise = listApplicationGallery(user)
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
    canCreate: hasPermission(user.permissions, 'applications:create'),
    canStart: hasPermission(user.permissions, 'applications:start'),
    canStop: hasPermission(user.permissions, 'applications:stop'),
    canDelete: hasPermission(user.permissions, 'applications:delete'),
    canViewSnapshots: hasPermission(user.permissions, 'applications:capture-screenshot'),
    canFilterByOwner: user.isPlatformAdmin,
    currentOwnerUserId: user.ownerUserId,
    initialSettings
  }
}
