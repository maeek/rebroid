import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime';
import type {
  AndroidDeviceGalleryRow,
  AndroidDeviceNavigationRow,
} from '@rebroid/core/contracts/android-devices';
import type { AndroidApplication } from '../../android-application.entity';
import { managedAndroidDevice } from './managed-android-device.dto';

const configuredDisplaySize = (
  app: AndroidApplication,
): AndroidDeviceNavigationRow['displaySize'] => {
  if (app.runtimeKind !== 'redroid') return null;
  const { width, height } = getRedroidDisplayDimensionsFromArgs(
    app.containerArgs,
  );
  return { width, height };
};

export const AndroidApplicationNavigationRowDto = {
  fromEntity(app: AndroidApplication): AndroidDeviceNavigationRow {
    const { id, name, ownerUserId, status, lifecycleStage } = app;
    return {
      ...managedAndroidDevice(app.kind),
      id,
      name,
      ownerUserId,
      status,
      lifecycleStage,
      displaySize: configuredDisplaySize(app),
    };
  },
};

export const AndroidApplicationGalleryRowDto = {
  fromEntity(
    app: AndroidApplication & { apkLabel?: string | null },
  ): AndroidDeviceGalleryRow {
    return {
      ...AndroidApplicationNavigationRowDto.fromEntity(app),
      containerImage: app.containerImage,
      apkPackageName: app.apkPackageName,
      apkLabel: app.apkLabel ?? null,
      updatedAt: app.updatedAt.toISOString(),
      egressRoute: app.egressRoute ?? null,
    };
  },
};
