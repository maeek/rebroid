import { createImageBuildRecipeSchema, startImageBuildSchema } from '@rebroid/core/contracts/container-images'
import {
  connectNetworkContainerSchema,
  copyContainerSchema,
  renameDockerContainerSchema,
  startContainerEditSchema
} from '@rebroid/core/contracts/docker'
import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import type {
  ContainerImageRecipeInput,
  DockerResourceRef,
  StartContainerImageBuildInput
} from '@/shared/contracts/platform'

export const dockerHostId = z.union([z.literal(localDockerHostId), z.uuid()])

/** A container, image or network by its id, or a volume by its name, on one Docker host. */
export const platformResourceTarget = z.object({
  hostId: dockerHostId,
  id: actionId
}) satisfies z.ZodType<DockerResourceRef>
export const platformRemoveInput = platformResourceTarget.extend({ force: z.boolean() })
export const platformRenameInput = platformResourceTarget.extend(renameDockerContainerSchema.shape)
export const platformContainerEditInput = platformResourceTarget.extend(
  startContainerEditSchema.omit({ containerId: true }).shape
)
export const platformContainerCopyInput = platformResourceTarget.extend(copyContainerSchema.shape)
export const platformNetworkDetachInput = platformResourceTarget.extend({ containerId: actionId })
export const platformNetworkConnectInput = platformResourceTarget.extend({
  ...connectNetworkContainerSchema.shape,
  containerId: actionId
})

export const buildContextFileTarget = z.object({ id: actionId })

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
