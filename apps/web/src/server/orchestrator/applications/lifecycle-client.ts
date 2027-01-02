import { androidDeviceCommandResultSchema } from '@rebroid/core/contracts/android-devices'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import { deviceCallerHeaders, startHeaders, type DeviceCaller, type DeviceStarter } from './caller'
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

  startApplication(id: string, input: SwitchApplicationProfileInput | undefined, starter: DeviceStarter) {
    return jsonRequest(
      `${applicationPath(id)}/lifecycle/start`,
      'POST',
      input ?? {},
      androidDeviceCommandResultSchema,
      { headers: startHeaders(starter) }
    ).catch(throwOpenAppQuotaError)
  },

  /** With `restart`, the account also has to be one that may start the device again. */
  stopApplication(id: string, input: StopAndroidDevice, caller: DeviceCaller) {
    return jsonRequest(`${applicationPath(id)}/lifecycle/stop`, 'POST', input, androidDeviceCommandResultSchema, {
      headers: deviceCallerHeaders(caller)
    })
  },

  recreateApplication(id: string, starter: DeviceStarter) {
    return emptyRequest(`${applicationPath(id)}/lifecycle/recreate`, androidDeviceCommandResultSchema, {
      method: 'POST',
      headers: startHeaders(starter)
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
