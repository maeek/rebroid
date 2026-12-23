import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type PlatformContainer = OrchestratorApiSchemas['DockerPlatformContainerDto'] & {
  applicationName?: string | null
}
export type PlatformContainerDetails = Omit<
  OrchestratorApiSchemas['DockerPlatformContainerDetailsDto'],
  'container'
> & {
  container: PlatformContainer
}
/** A container that workflows can run on. */
export type WorkflowContainer = OrchestratorApiSchemas['WorkflowContainerDto']
export type PlatformContainerLog = OrchestratorApiSchemas['DockerPlatformContainerLogDto']
export type PlatformContainerSummary = OrchestratorApiSchemas['DockerPlatformContainerSummaryDto']
export type PlatformContainerStats = OrchestratorApiSchemas['DockerPlatformContainerStatsDto']
export type PlatformImagePull = OrchestratorApiSchemas['ContainerImagePullJobDto']
export type PlatformImage = OrchestratorApiSchemas['DockerPlatformImageDto']
/** A device configured to run an image, whether or not its container exists. */
export type PlatformImageApplication = OrchestratorApiSchemas['DockerPlatformImageApplicationDto']
/** An image in the Docker inventory, with the devices configured to run it. */
export type PlatformInventoryImage = OrchestratorApiSchemas['DockerPlatformInventoryImageDto']
export type PlatformImageDetails = Omit<
  OrchestratorApiSchemas['DockerPlatformImageDetailsDto'],
  'image' | 'relatedContainers'
> & {
  image: PlatformInventoryImage
  relatedContainers: PlatformContainer[]
}
export type PlatformNetwork = OrchestratorApiSchemas['DockerPlatformNetworkDto']
export type PlatformNetworkDetails = Omit<
  OrchestratorApiSchemas['DockerPlatformNetworkDetailsDto'],
  'relatedContainers'
> & {
  relatedContainers: PlatformContainer[]
}
export type PlatformVolumeSize = OrchestratorApiSchemas['DockerVolumeSizeEstimateDto']
export type PlatformVolume = OrchestratorApiSchemas['DockerPlatformVolumeDto'] & {
  applicationName?: string | null
}
export type PlatformVolumeSizeRefresh = OrchestratorApiSchemas['DockerVolumeSizeRefreshResponseDto']
export type PlatformVolumeSizeCancel = OrchestratorApiSchemas['DockerVolumeSizeCancelResponseDto']
export type PlatformVolumeDetails = Omit<
  OrchestratorApiSchemas['DockerPlatformVolumeDetailsDto'],
  'volume' | 'relatedContainers'
> & {
  volume: PlatformVolume
  relatedContainers: PlatformContainer[]
}

type PlatformResourceOwnership = 'managed' | 'all'
type PlatformUsageFilter = 'all' | 'in-use' | 'unused' | 'unknown'
type PlatformAttachmentFilter = 'all' | 'attached' | 'unattached'

interface PlatformGridQuery {
  q?: string
  ownership?: PlatformResourceOwnership
  sort?: string
}

export interface PlatformImagesGridQuery extends PlatformGridQuery {
  usage?: PlatformUsageFilter
  runtimeKind?: 'all' | 'redroid' | 'generic'
  androidVersion?: string
  architecture?: string
  gmsMode?: 'all' | 'none' | 'microg' | 'gapps'
}

export interface PlatformImagesGridResult {
  items: PlatformInventoryImage[]
  facets: {
    androidVersions: string[]
    architectures: string[]
  }
}

export interface PlatformContainersGridQuery extends PlatformGridQuery {
  state?: string
  application?: string
  image?: string
  network?: string
}

export interface PlatformContainersGridResult {
  items: PlatformContainer[]
  orphanedCount: number
  facets: {
    states: string[]
    applications: string[]
    applicationNames?: Record<string, string>
    images: string[]
    networks: string[]
  }
}

export interface PlatformNetworksGridQuery extends PlatformGridQuery {
  driver?: string
  dockerScope?: string
  trait?: 'all' | 'internal' | 'attachable' | 'ingress'
  attachment?: PlatformAttachmentFilter
}

export interface PlatformNetworksGridResult {
  items: PlatformNetwork[]
  facets: {
    drivers: string[]
    scopes: string[]
  }
}

export interface PlatformVolumesGridQuery extends PlatformGridQuery {
  driver?: string
  /** Device ID from the volume's Rebroid labels. */
  application?: string
  /** `removed`: only volumes whose device no longer exists. */
  deviceStatus?: 'all' | 'removed'
  attachment?: PlatformAttachmentFilter
}

export interface PlatformVolumesGridResult {
  items: PlatformVolume[]
  summary: {
    /** Volumes in the ownership scope whose device no longer exists, before the other filters. */
    orphanedCount: number
    /** Known sizes of those volumes, in bytes. */
    orphanedBytes: number
    /** Volumes of any ownership whose size is being measured. */
    measuringCount: number
  }
  facets: {
    drivers: string[]
    applications: string[]
    applicationNames: Record<string, string>
  }
}

export type ContainerImageBuildStatus = OrchestratorApiSchemas['ContainerImageBuildJob']['status']
export type ContainerImageBuildContextFile = OrchestratorApiSchemas['ContainerImageBuildContextFile']
export type ContainerImageBuildRecipe = OrchestratorApiSchemas['ContainerImageBuildRecipe']
export type ContainerImageBuildJob = OrchestratorApiSchemas['ContainerImageBuildJob']
export type ContainerImageBuildKind = ContainerImageBuildJob['buildKind']
export type ContainerImageRecipeInput = OrchestratorApiSchemas['CreateContainerImageRecipeDto']
export type StartContainerImageBuildInput = OrchestratorApiSchemas['StartContainerImageBuildDto']

export type GappsBuildPresetsResponse = OrchestratorApiSchemas['GappsBuildPresetsResponseDto']
export type StartGappsBuildInput = OrchestratorApiSchemas['StartGappsBuildDto']
export type SupportedGappsAndroidVersion = StartGappsBuildInput['androidVersion']
