import { runtimeQuotaHeaderValues } from '@rebroid/core/android/runtime-quota'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import { throwOpenAppQuotaError } from './open-app-quota'
import type { ApplicationCommandResult, SwitchApplicationProfileInput } from '@/shared/contracts/application'

export const orchestratorAppLifecycleClient = {
  deleteSavedProfile(id: string, profileName: string) {
    return emptyRequest<ApplicationCommandResult>(
      `${applicationPath(id)}/lifecycle/profiles/${encodePathSegment(profileName)}`,
      {
        method: 'DELETE'
      }
    )
  },

  startApplication(id: string, input: SwitchApplicationProfileInput | undefined, maxOpenApps: number | null) {
    return jsonRequest<ApplicationCommandResult>(`${applicationPath(id)}/lifecycle/start`, 'POST', input ?? {}, {
      headers: runtimeQuotaHeaderValues({ maxOpenApps })
    }).catch(throwOpenAppQuotaError)
  },

  stopApplication(id: string) {
    return emptyRequest<ApplicationCommandResult>(`${applicationPath(id)}/lifecycle/stop`, { method: 'POST' })
  },

  recreateApplication(id: string, maxOpenApps: number | null) {
    return emptyRequest<ApplicationCommandResult>(`${applicationPath(id)}/lifecycle/recreate`, {
      method: 'POST',
      headers: runtimeQuotaHeaderValues({ maxOpenApps })
    }).catch(throwOpenAppQuotaError)
  },

  updateApk(id: string, uploadedApkId: string) {
    return jsonRequest<ApplicationCommandResult>(`${applicationPath(id)}/lifecycle/apk`, 'PUT', { uploadedApkId })
  }
}
