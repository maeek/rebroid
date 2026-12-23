import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import { throwOpenAppQuotaError } from './open-app-quota'
import { applicationCommandResultSchema } from './schemas'
import type { SwitchApplicationProfileInput } from '@/shared/contracts/application'

export const orchestratorAppLifecycleClient = {
  deleteSavedProfile(id: string, profileName: string) {
    return emptyRequest(
      `${applicationPath(id)}/lifecycle/profiles/${encodePathSegment(profileName)}`,
      applicationCommandResultSchema,
      {
        method: 'DELETE'
      }
    )
  },

  startApplication(id: string, input: SwitchApplicationProfileInput | undefined, maxOpenApps: number | null) {
    return jsonRequest(`${applicationPath(id)}/lifecycle/start`, 'POST', input ?? {}, applicationCommandResultSchema, {
      headers: runtimeQuotaHeaderValues({ maxOpenApps })
    }).catch(throwOpenAppQuotaError)
  },

  stopApplication(id: string) {
    return emptyRequest(`${applicationPath(id)}/lifecycle/stop`, applicationCommandResultSchema, { method: 'POST' })
  },

  recreateApplication(id: string, maxOpenApps: number | null) {
    return emptyRequest(`${applicationPath(id)}/lifecycle/recreate`, applicationCommandResultSchema, {
      method: 'POST',
      headers: runtimeQuotaHeaderValues({ maxOpenApps })
    }).catch(throwOpenAppQuotaError)
  },

  updateApk(id: string, uploadedApkId: string) {
    return jsonRequest(`${applicationPath(id)}/lifecycle/apk`, 'PUT', { uploadedApkId }, applicationCommandResultSchema)
  }
}
