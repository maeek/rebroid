import type { AndroidDeviceSummary } from '@rebroid/core/contracts/android-devices';
import type { AndroidApplication } from '../../android-application.entity';
import { managedAndroidDevice } from './managed-android-device.dto';

export const AndroidApplicationSummaryResponseDto = {
  fromEntity(app: AndroidApplication): AndroidDeviceSummary {
    return {
      ...managedAndroidDevice(app.kind),
      id: app.id,
      name: app.name,
      ownerUserId: app.ownerUserId,
      currentStatus: app.status,
      lifecycleStage: app.lifecycleStage,
      detail: app.statusDetail,
      apkPackageName: app.apkPackageName,
      egressRoute: app.egressRoute ?? null,
    };
  },
};
