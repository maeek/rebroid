import {
  managedAndroidDeviceOperations,
  type ManagedAndroidDeviceKind,
} from '@rebroid/core/android/android-device';

/** The fields every answer about a managed device starts with. */
export const managedAndroidDevice = (kind: ManagedAndroidDeviceKind) => ({
  kind,
  operations: [...managedAndroidDeviceOperations],
});
