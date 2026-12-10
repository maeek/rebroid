import type { DeviceRuntimeRef } from '../../../device-runtime/contracts/device-runtime-observation.port';
import type { AndroidApplication } from '../../android-application.entity';

export function deviceRuntimeRef(
  app: Pick<AndroidApplication, 'id' | 'networkName'>,
  runtimeId: string,
): DeviceRuntimeRef {
  return { applicationId: app.id, runtimeId, networkName: app.networkName };
}
