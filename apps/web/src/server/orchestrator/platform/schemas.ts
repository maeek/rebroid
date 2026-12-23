import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime'
import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  ContainerImageBuildRecipe,
  GappsBuildPresetsResponse,
  PlatformContainer,
  PlatformContainerDetails,
  PlatformContainerLog,
  PlatformContainerStats,
  PlatformContainerSummary,
  PlatformImage,
  PlatformImageApplication,
  PlatformImageDetails,
  PlatformImagePull,
  PlatformInventoryImage,
  PlatformNetwork,
  PlatformNetworkDetails,
  PlatformVolume,
  PlatformVolumeDetails,
  PlatformVolumeSize,
  PlatformVolumeSizeCancel,
  PlatformVolumeSizeRefresh,
  WorkflowContainer
} from '@/shared/contracts/platform'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const runtimeKindSchema = z.enum(['redroid', 'generic'])
const gmsModeSchema = z.enum(['none', 'microg', 'gapps'])
const signatureSpoofingSchema = z.enum(['not_applicable', 'external_required', 'present_unverified', 'verified'])

export const platformContainerSchema = contractObject<PlatformContainer>()({
  id: z.string(),
  shortId: z.string(),
  names: z.array(z.string()),
  image: z.string(),
  imageId: z.string(),
  command: z.string(),
  createdAt: z.string(),
  state: z.string(),
  status: z.string(),
  labels: jsonObject,
  managed: z.boolean(),
  orphaned: z.boolean(),
  applicationId: z.string().nullable(),
  component: z.string().nullable(),
  ports: z.array(jsonObject),
  networks: z.array(z.string()),
  applicationName: z.string().nullable().optional()
})

export const workflowContainerSchema = contractObject<WorkflowContainer>()({
  id: z.string(),
  name: z.string(),
  image: z.string(),
  state: z.enum(['running', 'off', 'paused', 'restarting', 'other']),
  composeProject: z.string().nullable()
})

const platformImageShape = {
  id: z.string(),
  shortId: z.string(),
  repoTags: z.array(z.string()),
  repoDigests: z.array(z.string()),
  sizeBytes: z.number(),
  sharedSizeBytes: z.number(),
  virtualSizeBytes: z.number(),
  createdAt: z.string(),
  labels: jsonObject,
  managed: z.boolean(),
  containers: z.number(),
  runtimeMetadata: jsonObject.nullable(),
  runtimeMetadataSource: z.enum(['stored', 'labels', 'name']).nullable()
}

const platformImageSchema = contractObject<PlatformImage>()(platformImageShape)

const platformImageApplicationSchema = contractObject<PlatformImageApplication>()({
  id: z.string(),
  name: z.string()
})

export const platformInventoryImageSchema = contractObject<PlatformInventoryImage>()({
  ...platformImageShape,
  applications: z.array(platformImageApplicationSchema)
})

export const platformNetworkSchema = contractObject<PlatformNetwork>()({
  id: z.string(),
  shortId: z.string(),
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  createdAt: z.string().nullable(),
  internal: z.boolean(),
  attachable: z.boolean(),
  ingress: z.boolean(),
  labels: jsonObject,
  managed: z.boolean(),
  containers: z.array(z.string()),
  subnets: z.array(z.string()),
  gateways: z.array(z.string())
})

const platformVolumeSizeSchema = contractObject<PlatformVolumeSize>()({
  volumeName: z.string(),
  bytes: z.number().nullable(),
  measuredAt: z.string().nullable(),
  state: z.enum(['measured', 'measuring', 'failed', 'unavailable', 'unknown']),
  failure: z.object({ reason: z.string(), failedAt: z.string() }).nullable()
})

export const platformVolumeSchema = contractObject<PlatformVolume>()({
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  createdAt: z.string().nullable(),
  labels: jsonObject,
  managed: z.boolean(),
  applicationId: z.string().nullable(),
  profile: z.string().nullable(),
  orphaned: z.boolean(),
  containers: z.array(z.object({ id: z.string(), name: z.string() })),
  size: platformVolumeSizeSchema,
  applicationName: z.string().nullable().optional()
})

export const platformVolumeSizeRefreshSchema = contractObject<PlatformVolumeSizeRefresh>()({
  queued: z.literal(true),
  volumeCount: z.number()
})

export const platformVolumeSizeCancelSchema = contractObject<PlatformVolumeSizeCancel>()({
  cancelled: z.boolean(),
  volumeCount: z.number()
})

export const platformVolumeDetailsSchema = contractObject<PlatformVolumeDetails>()({
  volume: platformVolumeSchema,
  inspect: jsonObject,
  relatedContainers: z.array(platformContainerSchema)
})

export const platformContainerDetailsSchema = contractObject<PlatformContainerDetails>()({
  container: platformContainerSchema,
  inspect: jsonObject,
  relatedImage: platformImageSchema.nullable(),
  relatedNetworks: z.array(platformNetworkSchema)
})

export const platformContainerSummarySchema = contractObject<PlatformContainerSummary>()({
  container: jsonObject,
  startedAt: z.string().nullable()
})

export const platformContainerLogSchema = contractObject<PlatformContainerLog>()({
  source: z.literal('container'),
  collectedAt: z.string(),
  entries: z.array(jsonObject)
})

export const platformContainerStatsSchema = contractObject<PlatformContainerStats>()({
  cpuUsagePercent: z.number(),
  memoryUsageBytes: z.number(),
  memoryLimitBytes: z.number().nullable(),
  networkRxBytes: z.number(),
  networkTxBytes: z.number(),
  collectedAt: z.string()
})

export const platformImagePullSchema = contractObject<PlatformImagePull>()({
  id: z.string(),
  image: z.string(),
  phase: z.enum(['queued', 'contacting-registry', 'transferring-layers', 'registering', 'pulled', 'failed'])
})

export const platformImageDetailsSchema = contractObject<PlatformImageDetails>()({
  image: platformInventoryImageSchema,
  inspect: jsonObject,
  relatedContainers: z.array(platformContainerSchema)
})

export const platformNetworkDetailsSchema = contractObject<PlatformNetworkDetails>()({
  network: platformNetworkSchema,
  inspect: jsonObject,
  relatedContainers: z.array(platformContainerSchema)
})

export const imageBuildContextFileSchema = contractObject<ContainerImageBuildContextFile>()({
  id: z.string(),
  originalName: z.string(),
  contextPath: z.string(),
  storedPath: z.string(),
  sizeBytes: z.number(),
  sha256: z.string(),
  createdAt: z.string()
})

export const imageBuildRecipeSchema = contractObject<ContainerImageBuildRecipe>()({
  id: z.string(),
  targetImage: z.string(),
  baseImage: z.string(),
  runtimeKind: runtimeKindSchema,
  androidVersion: z.string().nullable().optional(),
  architecture: z.string().nullable().optional(),
  gmsMode: gmsModeSchema,
  signatureSpoofing: signatureSpoofingSchema,
  dockerfile: z.string(),
  contextFileIdsJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string()
})

const stepId = z.string().regex(/^[a-z_]+$/)
const sourceLink = z.url({ protocol: /^https$/ })
const workflowSchema = z
  .object({
    builderId: z.string().min(1),
    sourceName: z.string().min(1),
    sourceLink,
    components: z.string().optional(),
    steps: z.array(z.object({ id: stepId, label: z.string().min(1), cacheable: z.boolean().optional() })).min(1)
  })
  .refine(({ steps }) => new Set(steps.map(step => step.id)).size === steps.length)
export const imageBuildJobSchema = contractObject<ContainerImageBuildJob>()({
  id: z.string(),
  targetImage: z.string(),
  baseImage: z.string(),
  runtimeKind: runtimeKindSchema,
  androidVersion: z.string().nullable().optional(),
  architecture: z.string().nullable().optional(),
  gmsMode: gmsModeSchema,
  signatureSpoofing: signatureSpoofingSchema,
  dockerfile: z.string(),
  contextFileIdsJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  recipeId: z.string().nullable().optional(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  buildKind: z.enum(['dockerfile_overlay', 'redroid_gapps_patch']),
  workflow: workflowSchema.nullable().optional(),
  phase: stepId,
  resolvedBaseDigest: z.string().nullable().optional(),
  mindTheGappsRevision: z.string().nullable().optional(),
  packageSha256: z.string().nullable().optional(),
  cacheState: z.enum(['not_applicable', 'hit', 'miss', 'built']),
  validationResults: jsonObject,
  logTail: z.string(),
  imageId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  finishedAt: z.string().nullable().optional()
})

export const latestImageBuildSchema = contractObject<OrchestratorApiSchemas['LatestContainerImageBuildDto']>()({
  job: imageBuildJobSchema.nullable()
})

export const gappsBuildPresetsSchema = contractObject<GappsBuildPresetsResponse>()({
  presets: z.array(
    z.object({
      androidVersion: z.enum(supportedGappsAndroidVersions),
      baseImage: z.string(),
      sourceBranch: z.string(),
      sourceRepository: z.string(),
      sourceLink,
      defaultTargetImage: z.string(),
      workflow: workflowSchema
    })
  ),
  resources: jsonObject
})

export const platformStartResponseSchema = contractObject<OrchestratorApiSchemas['DockerPlatformStartResponseDto']>()({
  id: z.string(),
  started: z.boolean()
})

export const platformStopResponseSchema = contractObject<OrchestratorApiSchemas['DockerPlatformStopResponseDto']>()({
  id: z.string(),
  stopped: z.boolean()
})

export const platformRemovalResponseSchema = contractObject<
  OrchestratorApiSchemas['DockerPlatformRemovalResponseDto']
>()({
  id: z.string(),
  removed: z.boolean()
})

export const platformNetworkDetachResponseSchema = contractObject<
  OrchestratorApiSchemas['DockerPlatformNetworkDetachResponseDto']
>()({
  networkId: z.string(),
  containerId: z.string(),
  detached: z.boolean()
})

export const gappsCacheClearedSchema = contractObject<{ androidVersion: string; cleared: boolean }>()({
  androidVersion: z.string(),
  cleared: z.boolean()
})
