import { cache } from 'react'
import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime'
import { unstable_rethrow } from 'next/navigation'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { getStoredAppIcon } from '@/server/app-icons/store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { getRequestId, normalizeRequestId } from '@/server/observability/request-id'
import { getSanitizedAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readWhileOn } from '@/server/orchestrator/features'
import { getServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { getApplicationOwnerDisplayName } from '@/server/users/owner-display-names'
import { isApplicationId } from '@/shared/model/application-id'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import type { AppPageFailureState } from '@/features/applications/components/app-page-failure'
import type { Metadata } from 'next'

const loadApplication = cache(async (id: string) => {
  try {
    return { app: mapAndroidApplicationToAppDefinition(await getSanitizedAccessibleApplication(id)) }
  } catch (error) {
    unstable_rethrow(error)
    const status =
      error instanceof PublicActionError || error instanceof OrchestratorRequestError ? error.status : undefined
    if (status === 404 || status === 403) {
      return { failure: { kind: 'not-found' } satisfies AppPageFailureState }
    }
    const upstreamId =
      error instanceof OrchestratorRequestError && error.requestId !== 'unknown'
        ? normalizeRequestId(error.requestId)
        : null
    const requestId = upstreamId ?? (await getRequestId())
    logger.error('application_page.load_failed', {
      requestId,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorStatus: status
    })
    return { failure: { kind: 'unavailable', requestId } satisfies AppPageFailureState }
  }
})

export const getApplicationLoadingDisplaySize = async (id: string) => {
  if (!isApplicationId(id)) return null
  const { app } = await loadApplication(id)
  if (!app) return null
  const { width, height } = getRedroidDisplayDimensionsFromArgs(app.containerArgs)
  return { width, height }
}

/** Names the browser tab after the app; the request shares its app read with the page. */
export const getApplicationPageMetadata = async (id: string): Promise<Metadata> => {
  if (!isApplicationId(id)) return {}
  const { app } = await loadApplication(id)
  return app ? { title: app.name } : {}
}

/**
 * Whether the AI agent has anything to run: an enabled provider with an enabled model. Read with the page so the
 * tool is either there from the first paint or absent.
 */
const loadAiAgentAvailable = async (permissions: PermissionMap) => {
  if (!hasPermission(permissions, 'automations:run') || !hasPermission(permissions, 'automations:run-ai')) return false
  try {
    const catalog = await readWhileOn('feature.ai', () => orchestratorSettingsClient.listAiModelCatalog(), [])
    return catalog.some(provider => provider.models.length > 0)
  } catch (error) {
    unstable_rethrow(error)
    return false
  }
}

/** What a section of the page needs; the app read is shared with the frame around it. */
export const getApplicationSectionData = async (id: string) => {
  const user = await getCurrentUserContext()
  const app = isApplicationId(id) ? (await loadApplication(id)).app : undefined
  return { app, isAdmin: user.isPlatformAdmin }
}

export const getApplicationPageData = async (id: string) => {
  const user = await getCurrentUserContext()
  if (!isApplicationId(id)) return { failure: { kind: 'invalid-link' } satisfies AppPageFailureState }
  // None of these needs the device, so they are read beside it.
  const shared = Promise.all([
    getServerOrchestratorUiSettings(),
    loadAiAgentAvailable(user.permissions),
    getStoredAppIcon(id)
  ])
  // Without the device nothing waits for them. Their failure is then nobody's.
  shared.catch(() => undefined)
  const result = await loadApplication(id)
  if (result.failure) return { failure: result.failure }

  const [[initialSettings, aiAgentAvailable, storedIcon], ownerDisplayName] = await Promise.all([
    shared,
    getApplicationOwnerDisplayName(user, result.app.ownerUserId)
  ])
  const icon = storedIcon ?? result.app.icon
  return {
    data: {
      aiAgentAvailable,
      app: { ...result.app, ownerDisplayName, icon },
      initialSettings,
      permissions: user.permissions,
      currentOwnerUserId: user.ownerUserId,
      isAdmin: user.isPlatformAdmin
    }
  }
}
