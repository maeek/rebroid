import type { AndroidDeviceCommandResult } from '@rebroid/core/contracts/android-devices';
import type { AndroidApplication } from '../../android-application.entity';
import { parseJsonStringArray } from '../utils/json-array';

const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

export const ApplicationCommandResultDto = {
  fromEntity(app: AndroidApplication): AndroidDeviceCommandResult {
    return {
      id: app.id,
      name: app.name,
      status: app.status,
      lifecycleStage: app.lifecycleStage,
      message: app.statusMessage,
      networkPolicy: {
        enabled: app.networkPolicyEnabled,
        allowCidrs: parseJsonStringArray(app.networkPolicyAllowCidrs),
        allowInternet: app.networkPolicyAllowInternet,
        status: app.networkPolicyStatus,
        message: app.networkPolicyMessage,
        appliedAt: toIso(app.networkPolicyAppliedAt),
      },
      profile: {
        mode: app.profileMode,
        name: app.profileName,
      },
      apk: {
        uploadedApkId: app.uploadedApkId,
        packageName: app.apkPackageName,
        originalName: app.apkOriginalName,
      },
    };
  },
};
