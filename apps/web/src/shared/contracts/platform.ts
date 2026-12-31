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
  ContainerUpdate,
  ContainerUpdateCheck,
  DockerContainer,
  DockerContainerDetails,
  DockerContainerLog,
  DockerContainerProcesses,
  DockerContainerRow,
  DockerContainerStats,
  DockerEngine,
  DockerHost,
  DockerImage,
  DockerImageDetails,
  DockerInventoryImage,
  DockerListedContainer,
  DockerNetwork,
  DockerNetworkDetails,
  DockerVolume,
  DockerVolumeDetails,
  DockerVolumeSize
} from '@rebroid/core/contracts/docker'

export type { DockerEngine, DockerHost }

/** A container, image or network by its id, or a volume by its name, on one Docker host. */
export interface DockerResourceRef {
  hostId: string
  id: string
}

/** A host whose resources are missing from a list, and why when that is known. */
export interface DockerHostUnavailable {
  id: string
  name: string
  reason: string | null
}

/** A row of a list that holds the resources of every Docker host. */
export type OnDockerHost<Row> = Row & { hostId: string; hostName: string }

/** The hosts a list was read from, Rebroid's own first. */
export interface DockerHostsRead {
  hosts: { id: string; name: string }[]
  unavailableHosts: DockerHostUnavailable[]
}

/** One kind of Docker resource as every host lists it. The list filters and sorts it. */
export type DockerInventory<Row> = DockerHostsRead & { rows: OnDockerHost<Row>[] }

export type PlatformContainer = DockerContainer & {
  applicationName?: string | null
  /** Told for the rows of a list. A container's own page has it in `access`. */
  ownService?: DockerListedContainer['ownService']
  /** Whether the name of its image has a newer one, for the rows of a list. */
  update?: DockerContainerRow['update']
  /** The name of its image to pull, for the rows of a list. */
  updateReference?: DockerContainerRow['updateReference']
  updateCheckedAt?: DockerContainerRow['updateCheckedAt']
  /** What it used lately, in a list. */
  usage?: DockerContainerRow['usage']
}
export type PlatformContainerDetails = Omit<DockerContainerDetails, 'container'> & {
  container: PlatformContainer
}
export type PlatformContainerLog = DockerContainerLog
export type PlatformContainerProcesses = DockerContainerProcesses
export type PlatformContainerStats = DockerContainerStats
export type PlatformImagePull = ImagePull

/** A pull that began, with the image that has the name until it is over. Missing when none has, or none is known. */
export interface StartedImagePull extends ImagePull {
  replacesId?: string
}

/** How a pull goes. */
export interface ImagePullProgress extends ImagePull {
  /** What became of the image that had the name before. Null until the pull is over, or when it is not known. */
  replaced: {
    /** Whether the name went to another image. If not, the host had the newest one already. */
    newer: boolean
    /** How many containers were made from the old image and stay on it. */
    containers: number
  } | null
}

export type PlatformContainerUpdate = ContainerUpdate

/** What the registries of every connected host said together, about its containers or its images. */
export interface PlatformUpdateCheck extends ContainerUpdateCheck {
  /** The hosts that could not be asked. */
  unavailableHosts: DockerHostUnavailable[]
}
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
/** A container that has networks of its own, with what decides whether one can be added. */
export type NetworkCandidateContainer = Pick<
  DockerListedContainer,
  'id' | 'shortId' | 'names' | 'image' | 'state' | 'networks' | 'managed' | 'applicationId' | 'ownService'
>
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
  /** Id of a Docker host. Without it the list shows every host. */
  host?: string
  ownership?: PlatformResourceOwnership
  sort?: string
}

export interface PlatformImagesGridQuery extends PlatformGridQuery {
  usage?: PlatformUsageFilter
  status?: NonNullable<PlatformInventoryImage['update']> | 'unchecked'
  /** `generic` finds what is not made for a device. The filters below find only images with Android. */
  runtimeKind?: 'all' | 'redroid' | 'generic'
  androidVersion?: string
  architecture?: string
  gmsMode?: 'all' | 'none' | 'microg' | 'gapps'
}

export interface PlatformImagesGridResult extends DockerHostsRead {
  items: OnDockerHost<PlatformInventoryImage>[]
  facets: {
    /** Whether any image holds Android. */
    android: boolean
    androidVersions: string[]
    architectures: string[]
  }
}

export interface PlatformContainersGridQuery extends PlatformGridQuery {
  state?: string
  /** Name of a Compose project. */
  project?: string
  application?: string
  /** The name of an image as the container shows it, or the id of one. */
  image?: string
  network?: string
  update?: NonNullable<PlatformContainer['update']> | 'unchecked'
}

export interface PlatformContainersGridResult extends DockerHostsRead {
  items: OnDockerHost<PlatformContainer>[]
  orphanedCount: number
  facets: {
    states: string[]
    projects: string[]
    applications: string[]
    applicationNames?: Record<string, string>
    images: string[]
    networks: string[]
    /** Empty until somebody has asked the registries. */
    updates: string[]
  }
}

export interface PlatformNetworksGridQuery extends PlatformGridQuery {
  driver?: string
  dockerScope?: string
  trait?: 'all' | 'internal' | 'attachable' | 'ingress'
  attachment?: PlatformAttachmentFilter
}

export interface PlatformNetworksGridResult extends DockerHostsRead {
  items: OnDockerHost<PlatformNetwork>[]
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

export interface PlatformVolumesGridResult extends DockerHostsRead {
  items: OnDockerHost<PlatformVolume>[]
  summary: {
    /** Volumes in the ownership scope whose device no longer exists, before the other filters. */
    orphanedCount: number
    /** Known sizes of those volumes, in bytes. */
    orphanedBytes: number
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
