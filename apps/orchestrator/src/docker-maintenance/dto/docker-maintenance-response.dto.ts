import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import {
  runtimeImageKinds,
  runtimeImageGmsModes,
  runtimeImageSignatureSpoofingStates,
  type RuntimeImageGmsMode,
  type RuntimeImageKind,
  type RuntimeImageMetadataSource,
  type RuntimeImageSignatureSpoofing,
} from '@rebroid/core/android/redroid-runtime';
import type { VolumeSizeState } from '../../docker/docker.types';

const volumeSizeStates = [
  'measured',
  'measuring',
  'failed',
  'unavailable',
  'unknown',
] as const satisfies readonly VolumeSizeState[];

class RuntimeImageMetadataDto {
  @ApiProperty({ enum: runtimeImageKinds })
  runtimeKind!: RuntimeImageKind;

  @ApiProperty({ type: String, nullable: true })
  androidVersion!: string | null;

  @ApiProperty({ type: String, nullable: true })
  architecture!: string | null;

  @ApiProperty({ enum: runtimeImageGmsModes })
  gmsMode!: RuntimeImageGmsMode;

  @ApiProperty({
    enum: runtimeImageSignatureSpoofingStates,
  })
  signatureSpoofing!: RuntimeImageSignatureSpoofing;
}

class DockerPlatformContainerPortDto {
  @ApiProperty()
  privatePort!: number;

  @ApiProperty({ type: Number, nullable: true })
  publicPort!: number | null;

  @ApiProperty()
  type!: string;

  @ApiProperty({ type: String, nullable: true })
  ip!: string | null;
}

export class DockerPlatformContainerDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  shortId!: string;

  @ApiProperty({ type: [String] })
  names!: string[];

  @ApiProperty()
  image!: string;

  @ApiProperty()
  imageId!: string;

  @ApiProperty()
  command!: string;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  state!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;

  @ApiProperty()
  managed!: boolean;

  @ApiProperty()
  orphaned!: boolean;

  @ApiProperty({ type: String, nullable: true })
  applicationId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  component!: string | null;

  @ApiProperty({ type: [DockerPlatformContainerPortDto] })
  ports!: DockerPlatformContainerPortDto[];

  @ApiProperty({ type: [String] })
  networks!: string[];
}

export class DockerPlatformContainerLogEntryDto {
  @ApiProperty({ enum: ['stdout', 'stderr'] })
  stream!: 'stdout' | 'stderr';

  @ApiProperty({ type: String, nullable: true })
  timestamp!: string | null;

  @ApiProperty()
  text!: string;
}

export class DockerPlatformContainerLogDto {
  @ApiProperty({ enum: ['container'] })
  source!: 'container';

  @ApiProperty()
  collectedAt!: string;

  @ApiProperty({ type: [DockerPlatformContainerLogEntryDto] })
  entries!: DockerPlatformContainerLogEntryDto[];
}

export class DockerPlatformContainerStatsDto {
  @ApiProperty()
  cpuUsagePercent!: number;

  @ApiProperty()
  memoryUsageBytes!: number;

  @ApiProperty({ type: Number, nullable: true })
  memoryLimitBytes!: number | null;

  @ApiProperty()
  networkRxBytes!: number;

  @ApiProperty()
  networkTxBytes!: number;

  @ApiProperty()
  collectedAt!: string;
}

export class DockerPlatformImageDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  shortId!: string;

  @ApiProperty({ type: [String] })
  repoTags!: string[];

  @ApiProperty({ type: [String] })
  repoDigests!: string[];

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty()
  sharedSizeBytes!: number;

  @ApiProperty()
  virtualSizeBytes!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;

  @ApiProperty()
  managed!: boolean;

  @ApiProperty()
  containers!: number;

  @ApiProperty({ type: () => RuntimeImageMetadataDto, nullable: true })
  runtimeMetadata!: RuntimeImageMetadataDto | null;

  @ApiProperty({ enum: ['stored', 'labels', 'name'], nullable: true })
  runtimeMetadataSource!: RuntimeImageMetadataSource | null;
}

export class DockerPlatformImageApplicationDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;
}

export class DockerPlatformInventoryImageDto extends DockerPlatformImageDto {
  @ApiProperty({
    type: [DockerPlatformImageApplicationDto],
    description:
      'Devices configured to run this image, including devices whose container is removed.',
  })
  applications!: DockerPlatformImageApplicationDto[];
}

export class DockerPlatformNetworkDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  shortId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  driver!: string;

  @ApiProperty()
  scope!: string;

  @ApiProperty({ type: String, nullable: true })
  createdAt!: string | null;

  @ApiProperty()
  internal!: boolean;

  @ApiProperty()
  attachable!: boolean;

  @ApiProperty()
  ingress!: boolean;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;

  @ApiProperty()
  managed!: boolean;

  @ApiProperty({ type: [String] })
  containers!: string[];

  @ApiProperty({ type: [String] })
  subnets!: string[];

  @ApiProperty({ type: [String] })
  gateways!: string[];
}

class DockerVolumeSizeFailureDto {
  @ApiProperty({
    description: 'Why the size helper could not measure the volume.',
  })
  reason!: string;

  @ApiProperty()
  failedAt!: string;
}

export class DockerVolumeSizeEstimateDto {
  @ApiProperty()
  volumeName!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Bytes the volume used when last measured.',
  })
  bytes!: number | null;

  @ApiProperty({ type: String, nullable: true })
  measuredAt!: string | null;

  @ApiProperty({
    enum: volumeSizeStates,
    description:
      'Sizes are measured only on request or by a scheduled maintenance task. measured: measured at measuredAt; measuring: waiting for or in the running measurement, keeping any older size; failed: the last attempt failed (see failure), keeping any older size; unavailable: never measured, and no volume helper image is available (the orchestrator runs outside a container and BACKUP_HELPER_IMAGE is unset); unknown: never measured.',
  })
  state!: VolumeSizeState;

  @ApiProperty({ type: DockerVolumeSizeFailureDto, nullable: true })
  failure!: DockerVolumeSizeFailureDto | null;
}

class DockerPlatformVolumeContainerDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;
}

export class DockerPlatformVolumeDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  driver!: string;

  @ApiProperty()
  scope!: string;

  @ApiProperty({ type: String, nullable: true })
  createdAt!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;

  @ApiProperty()
  managed!: boolean;

  @ApiProperty({ type: String, nullable: true })
  applicationId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  profile!: string | null;

  @ApiProperty()
  orphaned!: boolean;

  @ApiProperty({ type: [DockerPlatformVolumeContainerDto] })
  containers!: DockerPlatformVolumeContainerDto[];

  @ApiProperty({ type: DockerVolumeSizeEstimateDto })
  size!: DockerVolumeSizeEstimateDto;
}

export class DockerVolumeSizeRefreshResponseDto {
  @ApiProperty({ enum: [true] })
  queued!: true;

  @ApiProperty({
    description:
      'Existing volumes added to the measurement; volumes that no longer exist are left out.',
  })
  volumeCount!: number;
}

export class DockerVolumeSizeCancelResponseDto {
  @ApiProperty({
    description: 'False when no measurement was running.',
  })
  cancelled!: boolean;

  @ApiProperty({
    description:
      'Volumes waiting or being measured when it stopped. They keep their last sizes.',
  })
  volumeCount!: number;
}

export class DockerPlatformVolumeDetailsDto {
  @ApiProperty({ type: DockerPlatformVolumeDto })
  volume!: DockerPlatformVolumeDto;

  @ApiProperty({ type: 'object', additionalProperties: true })
  inspect!: Record<string, unknown>;

  @ApiProperty({ type: [DockerPlatformContainerDto] })
  relatedContainers!: DockerPlatformContainerDto[];
}

export class DockerPlatformContainerDetailsDto {
  @ApiProperty({ type: DockerPlatformContainerDto })
  container!: DockerPlatformContainerDto;

  @ApiProperty({ type: 'object', additionalProperties: true })
  inspect!: Record<string, unknown>;

  @ApiProperty({ type: DockerPlatformImageDto, nullable: true })
  relatedImage!: DockerPlatformImageDto | null;

  @ApiProperty({ type: [DockerPlatformNetworkDto] })
  relatedNetworks!: DockerPlatformNetworkDto[];
}

class DockerPlatformContainerHeaderDto extends PickType(
  DockerPlatformContainerDto,
  [
    'id',
    'shortId',
    'names',
    'state',
    'managed',
    'orphaned',
    'applicationId',
    'component',
  ] as const,
) {}

export class DockerPlatformContainerSummaryDto {
  @ApiProperty({ type: DockerPlatformContainerHeaderDto })
  container!: DockerPlatformContainerHeaderDto;

  @ApiProperty({ type: String, nullable: true })
  startedAt!: string | null;
}

export class DockerPlatformImageDetailsDto {
  @ApiProperty({ type: DockerPlatformInventoryImageDto })
  image!: DockerPlatformInventoryImageDto;

  @ApiProperty({ type: 'object', additionalProperties: true })
  inspect!: Record<string, unknown>;

  @ApiProperty({ type: [DockerPlatformContainerDto] })
  relatedContainers!: DockerPlatformContainerDto[];
}

export class DockerPlatformNetworkDetailsDto {
  @ApiProperty({ type: DockerPlatformNetworkDto })
  network!: DockerPlatformNetworkDto;

  @ApiProperty({ type: 'object', additionalProperties: true })
  inspect!: Record<string, unknown>;

  @ApiProperty({ type: [DockerPlatformContainerDto] })
  relatedContainers!: DockerPlatformContainerDto[];
}

export class DockerPlatformRemovalResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  removed!: boolean;
}

export class DockerPlatformNetworkDetachResponseDto {
  @ApiProperty()
  networkId!: string;

  @ApiProperty()
  containerId!: string;

  @ApiProperty()
  detached!: boolean;
}

export class DockerPlatformStartResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  started!: boolean;
}

export class DockerPlatformStopResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  stopped!: boolean;
}

class DockerPrunedImageDto {
  @ApiPropertyOptional()
  Deleted?: string;

  @ApiPropertyOptional()
  Untagged?: string;
}

export class DockerPruneResponseDto {
  @ApiPropertyOptional({ type: [String] })
  ContainersDeleted?: string[];

  @ApiPropertyOptional({ type: [DockerPrunedImageDto] })
  ImagesDeleted?: DockerPrunedImageDto[];

  @ApiPropertyOptional({ type: [String] })
  NetworksDeleted?: string[];

  @ApiPropertyOptional({ type: [String] })
  VolumesDeleted?: string[];

  @ApiPropertyOptional()
  SpaceReclaimed?: number;
}

export class DockerPruneAllResponseDto {
  @ApiProperty({ type: DockerPruneResponseDto })
  containers!: DockerPruneResponseDto;

  @ApiProperty({ type: DockerPruneResponseDto })
  networks!: DockerPruneResponseDto;

  @ApiProperty({ type: DockerPruneResponseDto })
  images!: DockerPruneResponseDto;

  @ApiProperty({ type: DockerPruneResponseDto })
  volumes!: DockerPruneResponseDto;
}
