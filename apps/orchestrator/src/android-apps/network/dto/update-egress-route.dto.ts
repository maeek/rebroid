import type { AndroidDeviceEgressRoute } from '@rebroid/core/contracts/android-devices';
import type { AndroidApplication } from '../../android-application.entity';

export const DeviceEgressRouteDto = {
  fromEntity(app: AndroidApplication): AndroidDeviceEgressRoute {
    return {
      egressRoute: app.egressRoute ?? null,
      networkPolicy: app.networkPolicyResult,
    };
  },
};
