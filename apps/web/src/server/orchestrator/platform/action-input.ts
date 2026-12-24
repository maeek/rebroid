import { runtimeImageGmsModes, runtimeImageKinds } from '@rebroid/core/android/redroid-runtime'
import { createImageBuildRecipeSchema, startImageBuildSchema } from '@rebroid/core/contracts/container-images'
import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import type {
  ContainerImageRecipeInput,
  PlatformContainersGridQuery,
  PlatformImagesGridQuery,
  PlatformNetworksGridQuery,
  PlatformVolumesGridQuery,
  StartContainerImageBuildInput
} from '@/shared/contracts/platform'

/** A Docker container, image, network or build context file. */
export const platformResourceTarget = z.object({ id: actionId })
export const platformRemoveInput = platformResourceTarget.extend({ force: z.boolean() })
export const platformNetworkDetachInput = z.object({ networkId: actionId, containerId: actionId })

const gridText = z.string().max(512).optional()
const gridQuery = {
  q: gridText,
  ownership: z.enum(['managed', 'all']).optional(),
  sort: gridText
}

// Grid queries come from page search parameters shared by all the grids, so unrelated keys are dropped.
export const containersGridQuery = z.object({
  ...gridQuery,
  state: gridText,
  application: gridText,
  image: gridText,
  network: gridText
}) satisfies z.ZodType<PlatformContainersGridQuery>

export const imagesGridQuery = z.object({
  ...gridQuery,
  usage: z.enum(['all', 'in-use', 'unused', 'unknown']).optional(),
  runtimeKind: z.enum(['all', ...runtimeImageKinds]).optional(),
  androidVersion: gridText,
  architecture: gridText,
  gmsMode: z.enum(['all', ...runtimeImageGmsModes]).optional()
}) satisfies z.ZodType<PlatformImagesGridQuery>

export const networksGridQuery = z.object({
  ...gridQuery,
  driver: gridText,
  dockerScope: gridText,
  trait: z.enum(['all', 'internal', 'attachable', 'ingress']).optional(),
  attachment: z.enum(['all', 'attached', 'unattached']).optional()
}) satisfies z.ZodType<PlatformNetworksGridQuery>

export const volumesGridQuery = z.object({
  ...gridQuery,
  driver: gridText,
  application: gridText,
  deviceStatus: z.enum(['all', 'removed']).optional(),
  attachment: z.enum(['all', 'attached', 'unattached']).optional()
}) satisfies z.ZodType<PlatformVolumesGridQuery>

export const containerLogsInput = platformResourceTarget.extend({
  tail: z.int().min(1).max(1000),
  sinceSeconds: z.int().positive().nullable()
})

const runtimeChoices = { runtimeKind: true, gmsMode: true, signatureSpoofing: true } as const

export const imageRecipeInput = createImageBuildRecipeSchema.required(
  runtimeChoices
) satisfies z.ZodType<ContainerImageRecipeInput>

export const imageBuildInput = startImageBuildSchema.required(
  runtimeChoices
) satisfies z.ZodType<StartContainerImageBuildInput>
