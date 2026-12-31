import type { ExternalDevice } from '@rebroid/core/contracts/external-devices';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { isTrustedExternalDevice } from './external-device-trust';

export const ExternalAndroidDeviceDto = {
  fromEntity(device: ExternalAndroidDevice): ExternalDevice {
    const remembered = isTrustedExternalDevice(device);
    return {
      kind: 'external',
      id: device.id,
      name: device.name,
      ownerUserId: device.ownerUserId,
      transport: device.transport,
      connection: device.connection,
      createdAt: device.createdAt.toISOString(),
      remembered,
      rememberedUntil:
        remembered && device.trustExpiresAt
          ? device.trustExpiresAt.toISOString()
          : null,
      unattendedConnect: remembered && device.unattendedConnect,
    };
  },
};
