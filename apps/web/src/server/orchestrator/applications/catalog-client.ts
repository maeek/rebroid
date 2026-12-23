import { managedAndroidDeviceKind } from '@rebroid/core/android/android-device'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { emptyRequest, jsonRequest, OrchestratorRequestError } from '../request'
import { applicationPath } from './application-path'
import { applicationImageAccessHeaders, type ApplicationImageActor } from './image-access'
import { throwOpenAppQuotaError } from './open-app-quota'
import {
  androidApplicationDetailRefreshSchema,
  androidApplicationGalleryRowSchema,
  androidApplicationNavigationRowSchema,
  androidApplicationSchema,
  androidApplicationSummarySchema,
  androidDeviceViewerTargetSchema,
  applicationCommandResultSchema,
  defaultImagePlayServicesSchema,
  deleteAndroidApplicationResponseSchema
} from './schemas'
import type {
  CloneApplicationInput,
  CreateAndroidApplicationInput,
  UpdateAndroidApplicationInput
} from '@/shared/contracts/application'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const forbiddenMessages = new Map([
  ['application_image_forbidden', 'You do not have permission to use this runtime image.'],
  [
    'application_container_args_forbidden',
    'Only administrators can change container arguments other than display settings while devices can reach the host.'
  ]
])

const imageAccessError = (error: unknown) => {
  const message =
    error instanceof OrchestratorRequestError && error.details?.code
      ? forbiddenMessages.get(error.details.code)
      : undefined
  return message ? new PublicActionError(message, { code: 'forbidden', status: 403 }) : null
}

const throwAppCreateError = (error: unknown): never => {
  const forbidden = imageAccessError(error)
  if (forbidden) throw forbidden
  return throwOpenAppQuotaError(error)
}

const throwAppUpdateError = (error: unknown): never => {
  throw imageAccessError(error) ?? error
}

export const orchestratorAppCatalogClient = {
  createApplication(
    input: CreateAndroidApplicationInput,
    requestId: string,
    maxOpenApps: number | null,
    actor: ApplicationImageActor
  ) {
    return jsonRequest(
      '/devices',
      'POST',
      { ...input, kind: managedAndroidDeviceKind },
      applicationCommandResultSchema,
      {
        headers: {
          ...runtimeQuotaHeaderValues({ maxOpenApps }),
          ...applicationImageAccessHeaders(actor),
          'x-request-id': requestId
        }
      }
    ).catch(throwAppCreateError)
  },

  defaultImagePlayServices() {
    return emptyRequest('/devices/default-image/play-services', defaultImagePlayServicesSchema)
  },

  listApplications(ownerUserId?: string) {
    const query = new URLSearchParams()
    if (ownerUserId) query.set('ownerUserId', ownerUserId)
    const suffix = query.size > 0 ? `?${query.toString()}` : ''
    return emptyRequest(`/devices${suffix}`, z.array(androidApplicationSchema))
  },

  listApplicationGallery(ownerUserId?: string) {
    const suffix = ownerUserId ? `?${new URLSearchParams({ ownerUserId })}` : ''
    return emptyRequest(`/devices/gallery${suffix}`, z.array(androidApplicationGalleryRowSchema))
  },

  async listApplicationNavigation(query: OrchestratorApiSchemas['ListAndroidApplicationNavigationDto']) {
    const rows = await jsonRequest('/devices/navigation', 'POST', query, z.array(androidApplicationNavigationRowSchema))
    return rows.map(({ status, ...row }) => ({ ...row, currentStatus: status }))
  },

  listApplicationSummaries(
    ownerUserId?: string,
    filters?: { applicationIds?: readonly string[]; includeRunning?: boolean }
  ) {
    const query = new URLSearchParams()
    if (ownerUserId) query.set('ownerUserId', ownerUserId)
    for (const id of filters?.applicationIds ?? []) query.append('applicationIds', id)
    if (filters?.includeRunning) query.set('includeRunning', 'true')
    const suffix = query.size > 0 ? `?${query.toString()}` : ''
    return emptyRequest(`/devices/summaries${suffix}`, z.array(androidApplicationSummarySchema))
  },

  getApplication(id: string, signal?: AbortSignal) {
    return emptyRequest(applicationPath(id), androidApplicationSchema, { signal })
  },

  refreshApplicationDetail(id: string, revision?: string, signal?: AbortSignal) {
    const query = revision ? `?${new URLSearchParams({ revision })}` : ''
    return emptyRequest(`${applicationPath(id)}/detail${query}`, androidApplicationDetailRefreshSchema, { signal })
  },

  getViewerRuntime(id: string, signal?: AbortSignal) {
    return emptyRequest(`${applicationPath(id)}/viewer-runtime`, androidDeviceViewerTargetSchema, { signal })
  },

  cloneApplication(id: string, input: CloneApplicationInput, maxOpenApps: number | null, actor: ApplicationImageActor) {
    return jsonRequest(`${applicationPath(id)}/clone`, 'POST', input, applicationCommandResultSchema, {
      headers: { ...runtimeQuotaHeaderValues({ maxOpenApps }), ...applicationImageAccessHeaders(actor) }
    }).catch(throwAppCreateError)
  },

  updateApplication(id: string, input: UpdateAndroidApplicationInput, actor: ApplicationImageActor) {
    return jsonRequest(applicationPath(id), 'PATCH', input, applicationCommandResultSchema, {
      headers: applicationImageAccessHeaders(actor)
    }).catch(throwAppUpdateError)
  },

  deleteApplication(id: string, removeData = true) {
    const query = new URLSearchParams({ removeData: String(removeData) })
    return emptyRequest(`${applicationPath(id)}?${query.toString()}`, deleteAndroidApplicationResponseSchema, {
      method: 'DELETE'
    })
  }
}
