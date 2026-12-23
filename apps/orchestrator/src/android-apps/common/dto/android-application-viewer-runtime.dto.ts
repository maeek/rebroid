import type { AndroidDeviceViewerTarget } from '@rebroid/core/contracts/android-runtime';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type { AndroidApplication } from '../../android-application.entity';

export const AndroidDeviceViewerTargetDto = {
  fromRuntime(
    device: Pick<
      AndroidApplication,
      'id' | 'kind' | 'ownerUserId' | 'status' | 'containerId'
    >,
  ): AndroidDeviceViewerTarget {
    return {
      deviceId: device.id,
      kind: device.kind,
      ownerUserId: device.ownerUserId,
      runtimeId:
        device.status === AndroidApplicationStatus.Running
          ? device.containerId
          : null,
    };
  },
};
