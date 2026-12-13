import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  runtimeImageKinds,
  stripManagedRedroidGpuArgs,
  type RuntimeImageKind,
} from '@rebroid/core/android/redroid-runtime';
import {
  viewerTransports,
  type ViewerTransport,
} from '@rebroid/core/android/viewer-control';
import { AndroidRenderingSettingsDto } from '../../../settings/dto/android-rendering-settings.dto';
import { parseJsonStringArray } from '../utils/json-array';
import { AndroidApplication } from '../../android-application.entity';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { parseSavedProfiles } from '../utils/android-apps-profile-history.utils';
import { ManagedAndroidDeviceDto } from './managed-android-device.dto';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import {
  AndroidApplicationFailure,
  AndroidApplicationStatusDetail,
  AndroidEgressRoute,
  AndroidImagePullProgress,
  AndroidNetworkPolicyResult,
} from '../../android-application.entity';

const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

class AndroidApplicationStatusResponseDto {
  @ApiProperty({ enum: AndroidApplicationStatus })
  currentStatus!: AndroidApplicationStatus;

  @ApiProperty({ enum: AndroidApplicationLifecycleStage })
  lifecycleStage!: AndroidApplicationLifecycleStage;

  @ApiProperty({ type: String, nullable: true })
  message!: string | null;

  @ApiProperty({
    type: () => AndroidApplicationStatusDetail,
    nullable: true,
  })
  detail!: AndroidApplicationStatusDetail | null;

  @ApiProperty({ type: () => AndroidImagePullProgress, nullable: true })
  progress!: AndroidImagePullProgress | null;

  @ApiProperty()
  recreateRequired!: boolean;

  @ApiProperty({ type: String, nullable: true })
  lastScrcpyActivityAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastStartedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastStoppedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  provisioningStartedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  provisioningCompletedAt!: string | null;
}

class AndroidApplicationErrorResponseDto {
  @ApiProperty({ type: () => AndroidApplicationFailure, nullable: true })
  failure!: AndroidApplicationFailure | null;
}

class AndroidApplicationRuntimeResourcesDto {
  @ApiProperty({ type: Number, nullable: true })
  memoryLimitMb!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  cpuLimitCpus!: number | null;
}

class AndroidApplicationRuntimeDto {
  @ApiProperty()
  image!: string;

  @ApiProperty({ enum: runtimeImageKinds })
  kind!: RuntimeImageKind;

  @ApiProperty()
  containerName!: string;

  @ApiProperty({ type: String, nullable: true })
  containerId!: string | null;

  @ApiPropertyOptional({
    type: () => AndroidRenderingSettingsDto,
    nullable: true,
  })
  appliedRendering?: AndroidRenderingSettingsDto | null;

  @ApiProperty({ type: String, nullable: true })
  containerArgs!: string | null;

  @ApiProperty()
  adbPort!: number;

  @ApiProperty({ enum: viewerTransports })
  scrcpyTransport!: ViewerTransport;

  @ApiProperty()
  inactivityTimeoutSeconds!: number;

  @ApiProperty({ type: () => AndroidApplicationRuntimeResourcesDto })
  resources!: AndroidApplicationRuntimeResourcesDto;
}

class AndroidApplicationStorageDto {
  @ApiProperty()
  volumeName!: string;

  @ApiProperty({ enum: ApplicationProfileMode })
  profileMode!: ApplicationProfileMode;

  @ApiProperty({ type: String, nullable: true })
  profileName!: string | null;

  @ApiProperty({ type: () => [AndroidApplicationSavedProfileDto] })
  savedProfiles!: AndroidApplicationSavedProfileDto[];
}

class AndroidApplicationSavedProfileDto {
  @ApiProperty({ enum: ApplicationProfileMode })
  mode!: ApplicationProfileMode;

  @ApiProperty()
  name!: string;
}

class AndroidApplicationNetworkPolicyDto {
  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: [String] })
  allowCidrs!: string[];

  @ApiProperty({
    description:
      'Public internet destinations are also allowed while local networks stay blocked.',
  })
  allowInternet!: boolean;

  @ApiProperty({
    type: () => AndroidNetworkPolicyResult,
    nullable: true,
  })
  result!: AndroidNetworkPolicyResult | null;

  @ApiProperty({ type: String, nullable: true })
  appliedAt!: string | null;
}

class AndroidApplicationNetworkDto {
  @ApiProperty()
  networkName!: string;

  @ApiProperty({ type: () => AndroidApplicationNetworkPolicyDto })
  policy!: AndroidApplicationNetworkPolicyDto;
}

class AndroidApplicationApkDto {
  @ApiProperty({ type: String, nullable: true })
  filePath!: string | null;

  @ApiProperty({ type: String, nullable: true })
  originalName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  packageName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  uploadedApkId!: string | null;
}

export class AndroidApplicationResponseDto extends ManagedAndroidDeviceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  ownerUserId!: string | null;

  @ApiProperty({ type: () => AndroidApplicationStatusResponseDto })
  status!: AndroidApplicationStatusResponseDto;

  @ApiProperty({ type: () => AndroidApplicationErrorResponseDto })
  errors!: AndroidApplicationErrorResponseDto;

  @ApiProperty({ type: () => AndroidApplicationRuntimeDto })
  runtime!: AndroidApplicationRuntimeDto;

  @ApiProperty({ type: () => AndroidApplicationStorageDto })
  storage!: AndroidApplicationStorageDto;

  @ApiProperty({ type: () => AndroidApplicationNetworkDto })
  network!: AndroidApplicationNetworkDto;

  @ApiProperty({ type: () => AndroidApplicationApkDto })
  apk!: AndroidApplicationApkDto;

  @ApiPropertyOptional({
    type: () => AndroidEgressRoute,
    nullable: true,
    description:
      'The egress gateway the device reaches the internet through, with its state. Null is Direct.',
  })
  egressRoute?: AndroidEgressRoute | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional({
    description: 'Revision of stored app detail, excluding viewer activity.',
  })
  detailRevision?: string;

  static fromEntity(app: AndroidApplication): AndroidApplicationResponseDto {
    return {
      ...ManagedAndroidDeviceDto.describe(app.kind),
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
  }
}

export class AndroidApplicationDetailStateDto {
  @ApiProperty({ type: () => AndroidApplicationStatusResponseDto })
  status!: AndroidApplicationStatusResponseDto;

  @ApiProperty({ type: () => AndroidApplicationErrorResponseDto })
  errors!: AndroidApplicationErrorResponseDto;

  @ApiProperty()
  updatedAt!: string;

  static fromEntity(app: AndroidApplication): AndroidApplicationDetailStateDto {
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
  }
}

export class AndroidApplicationDetailRefreshDto {
  @ApiProperty({ type: String, nullable: true })
  ownerUserId!: string | null;

  @ApiProperty({ type: AndroidApplicationDetailStateDto, nullable: true })
  state!: AndroidApplicationDetailStateDto | null;

  @ApiProperty({ type: AndroidApplicationResponseDto, nullable: true })
  app!: AndroidApplicationResponseDto | null;
}
