import { androidDeviceCommandResultSchema } from '@rebroid/core/contracts/android-devices'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import { throwOpenAppQuotaError } from './open-app-quota'
import type { SwitchApplicationProfileInput } from '@/shared/contracts/application'
import type { StopAndroidDevice } from '@rebroid/core/contracts/android-devices'

export const orchestratorAppLifecycleClient = {
  deleteSavedProfile(id: string, profileName: string) {
    return emptyRequest(
      `${applicationPath(id)}/lifecycle/profiles/${encodePathSegment(profileName)}`,
      androidDeviceCommandResultSchema,
      {
        method: 'DELETE'
      }
    )
  },

  startApplication(id: string, input: SwitchApplicationProfileInput | undefined, maxOpenApps: number | null) {
    return jsonRequest(
      `${applicationPath(id)}/lifecycle/start`,
      'POST',
      input ?? {},
      androidDeviceCommandResultSchema,
      {
        headers: runtimeQuotaHeaderValues({ maxOpenApps })
      }
    ).catch(throwOpenAppQuotaError)
  },

  stopApplication(id: string, input: StopAndroidDevice = {}) {
    return jsonRequest(`${applicationPath(id)}/lifecycle/stop`, 'POST', input, androidDeviceCommandResultSchema)
  },

  recreateApplication(id: string, maxOpenApps: number | null) {
    return emptyRequest(`${applicationPath(id)}/lifecycle/recreate`, androidDeviceCommandResultSchema, {
      method: 'POST',
      headers: runtimeQuotaHeaderValues({ maxOpenApps })
    }).catch(throwOpenAppQuotaError)
  },

  updateApk(id: string, uploadedApkId: string) {
    return jsonRequest(
      `${applicationPath(id)}/lifecycle/apk`,
      'PUT',
      { uploadedApkId },
      androidDeviceCommandResultSchema
    )
  }
}
