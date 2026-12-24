import type {
  CreateImageBuildRecipe,
  GappsBuildPresets,
  ImageBuildContextFile,
  ImageBuildJob,
  ImageBuildKind,
  ImageBuildRecipe,
  ImageBuildStatus,
  ImagePull,
  StartGappsBuild,
  StartImageBuild
} from '@rebroid/core/contracts/container-images'
import type {
  DockerContainer,
  DockerContainerDetails,
  DockerContainerLog,
  DockerContainerStats,
  DockerContainerSummary,
  DockerImage,
  DockerImageDetails,
  DockerInventoryImage,
  DockerNetwork,
  DockerNetworkDetails,
  DockerVolume,
  DockerVolumeDetails,
  DockerVolumeSize
} from '@rebroid/core/contracts/docker'

export type PlatformContainer = DockerContainer & {
  applicationName?: string | null
}
export type PlatformContainerDetails = Omit<DockerContainerDetails, 'container'> & {
  container: PlatformContainer
}
export type PlatformContainerLog = DockerContainerLog
export type PlatformContainerSummary = DockerContainerSummary
export type PlatformContainerStats = DockerContainerStats
export type PlatformImagePull = ImagePull
export type PlatformImage = DockerImage
/** An image in the Docker inventory, with the devices configured to run it. */
export type PlatformInventoryImage = DockerInventoryImage
export type PlatformImageDetails = Omit<DockerImageDetails, 'relatedContainers'> & {
  relatedContainers: PlatformContainer[]
}
export type PlatformNetwork = DockerNetwork
export type PlatformNetworkDetails = Omit<DockerNetworkDetails, 'relatedContainers'> & {
  relatedContainers: PlatformContainer[]
}
export type PlatformVolumeSize = DockerVolumeSize
export type PlatformVolume = DockerVolume & {
  applicationName?: string | null
}
export type PlatformVolumeDetails = Omit<DockerVolumeDetails, 'volume' | 'relatedContainers'> & {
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

export type ContainerImageBuildStatus = ImageBuildStatus
export type ContainerImageBuildContextFile = ImageBuildContextFile
export type ContainerImageBuildRecipe = ImageBuildRecipe
export type ContainerImageBuildJob = ImageBuildJob
export type ContainerImageBuildKind = ImageBuildKind

/** The image builder always says what its image contains, instead of leaving it to the defaults. */
type WithRuntimeChoices<Input extends CreateImageBuildRecipe> = Input &
  Required<Pick<Input, 'runtimeKind' | 'gmsMode' | 'signatureSpoofing'>>
export type ContainerImageRecipeInput = WithRuntimeChoices<CreateImageBuildRecipe>
export type StartContainerImageBuildInput = WithRuntimeChoices<StartImageBuild>

export type GappsBuildPresetsResponse = GappsBuildPresets
export type StartGappsBuildInput = StartGappsBuild
export type SupportedGappsAndroidVersion = StartGappsBuildInput['androidVersion']
