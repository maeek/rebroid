import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime'
import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  ContainerImageBuildRecipe,
  GappsBuildPresetsResponse,
  PlatformImagePull
} from '@/shared/contracts/platform'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const runtimeKindSchema = z.enum(['redroid', 'generic'])
const gmsModeSchema = z.enum(['none', 'microg', 'gapps'])
const signatureSpoofingSchema = z.enum(['not_applicable', 'external_required', 'present_unverified', 'verified'])

export const platformImagePullSchema = contractObject<PlatformImagePull>()({
  id: z.string(),
  image: z.string(),
  phase: z.enum(['queued', 'contacting-registry', 'transferring-layers', 'registering', 'pulled', 'failed'])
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

export const gappsCacheClearedSchema = contractObject<{ androidVersion: string; cleared: boolean }>()({
  androidVersion: z.string(),
  cleared: z.boolean()
})
