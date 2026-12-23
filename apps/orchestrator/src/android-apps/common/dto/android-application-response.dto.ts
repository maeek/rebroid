/* oxlint-disable no-redeclare -- a type may share the name of its presenter */

import { stripManagedRedroidGpuArgs } from '@rebroid/core/android/redroid-runtime';
import type {
  AndroidDevice,
  AndroidDeviceDetailState,
} from '@rebroid/core/contracts/android-devices';
import type { AndroidApplication } from '../../android-application.entity';
import { parseSavedProfiles } from '../utils/android-apps-profile-history.utils';
import { parseJsonStringArray } from '../utils/json-array';
import { managedAndroidDevice } from './managed-android-device.dto';

export type { AndroidDeviceDetailRefresh as AndroidApplicationDetailRefreshDto } from '@rebroid/core/contracts/android-devices';

const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

export const AndroidApplicationDetailStateDto = {
  fromEntity(app: AndroidApplication): AndroidDeviceDetailState {
    return {
      status: {
        currentStatus: app.status,
        lifecycleStage: app.lifecycleStage,
        message: app.statusMessage,
        detail: app.statusDetail,
        progress: app.imagePullProgress,
        recreateRequired: app.recreateContainerOnNextStart,
        lastScrcpyActivityAt: toIso(app.lastScrcpyActivityAt),
        lastStartedAt: toIso(app.lastStartedAt),
        lastStoppedAt: toIso(app.lastStoppedAt),
        provisioningStartedAt: toIso(app.provisioningStartedAt),
        provisioningCompletedAt: toIso(app.provisioningCompletedAt),
      },
      errors: {
        failure: app.failure,
      },
      updatedAt: toIso(app.updatedAt) ?? new Date().toISOString(),
    };
  },
};

export type AndroidApplicationResponseDto = AndroidDevice;
export const AndroidApplicationResponseDto = {
  fromEntity(app: AndroidApplication): AndroidDevice {
    return {
      ...managedAndroidDevice(app.kind),
      id: app.id,
      name: app.name,
      ownerUserId: app.ownerUserId,
      ...AndroidApplicationDetailStateDto.fromEntity(app),
      runtime: {
        image: app.containerImage,
        kind: app.runtimeKind,
        containerName: app.containerName,
        containerId: app.containerId,
        appliedRendering:
          app.appliedRendering &&
          app.appliedRendering.containerId === app.containerId
            ? {
                mode: app.appliedRendering.mode,
                renderDevice: app.appliedRendering.renderDevice,
              }
            : null,
        containerArgs:
          app.runtimeKind === 'redroid'
            ? stripManagedRedroidGpuArgs(app.containerArgs)
            : app.containerArgs,
        adbPort: app.adbPort,
        scrcpyTransport: app.scrcpyTransport,
        inactivityTimeoutSeconds: app.inactivityTimeoutSeconds,
        resources: {
          memoryLimitMb: app.memoryLimitMb,
          cpuLimitCpus: app.cpuLimitCpus,
        },
      },
      storage: {
        volumeName: app.volumeName,
        profileMode: app.profileMode,
        profileName: app.profileName,
        savedProfiles: parseSavedProfiles(app.savedProfilesJson),
      },
      network: {
        networkName: app.networkName,
        policy: {
          enabled: app.networkPolicyEnabled,
          allowCidrs: parseJsonStringArray(app.networkPolicyAllowCidrs),
          allowInternet: app.networkPolicyAllowInternet,
          result: app.networkPolicyResult,
          appliedAt: toIso(app.networkPolicyAppliedAt),
        },
      },
      egressRoute: app.egressRoute ?? null,
      apk: {
        filePath: app.apkFilePath,
        originalName: app.apkOriginalName,
        packageName: app.apkPackageName,
        uploadedApkId: app.uploadedApkId,
      },
      createdAt: toIso(app.createdAt) ?? new Date().toISOString(),
    };
  },
};
