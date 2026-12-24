import { runtimeImageGmsModes, runtimeImageKinds } from '@rebroid/core/android/redroid-runtime'
import { createImageBuildRecipeSchema, startImageBuildSchema } from '@rebroid/core/contracts/container-images'
import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import type {
  ContainerImageRecipeInput,
  DockerResourceRef,
  PlatformContainersGridQuery,
  PlatformImagesGridQuery,
  PlatformNetworksGridQuery,
  PlatformVolumesGridQuery,
  StartContainerImageBuildInput
} from '@/shared/contracts/platform'

export const dockerHostId = z.union([z.literal(localDockerHostId), z.uuid()])

/** A container, image or network by its id, or a volume by its name, on one Docker host. */
export const platformResourceTarget = z.object({
  hostId: dockerHostId,
  id: actionId
}) satisfies z.ZodType<DockerResourceRef>
export const platformRemoveInput = platformResourceTarget.extend({ force: z.boolean() })
export const platformNetworkDetachInput = platformResourceTarget.extend({ containerId: actionId })

/** What an action is called with. An id alone means Rebroid's own host. */
export type PlatformResourceInput = DockerResourceRef | string

/** Reads the target as it was sent, to be parsed next. */
export const resourceOnHost = (target: PlatformResourceInput) =>
  typeof target === 'string' ? { hostId: localDockerHostId, id: target } : target

export const buildContextFileTarget = z.object({ id: actionId })

const gridText = z.string().max(512).optional()
const gridQuery = {
  q: gridText,
  host: gridText,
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
