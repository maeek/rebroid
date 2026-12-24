'use server'

import { latestImageBuildQuerySchema } from '@rebroid/core/contracts/container-images'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { requireFeature } from '../features'
import {
  buildContextFileTarget,
  dockerHostId,
  imageBuildInput,
  imageRecipeInput,
  imagesGridQuery,
  platformRemoveInput,
  platformResourceTarget,
  resourceOnHost,
  type PlatformResourceInput
} from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { readDockerHosts } from './docker-hosts'
import { resolveManualImageReference } from './manual-image-reference'
import { runAuditedDockerHostAction, runAuditedPlatformAction } from './platform-audit'
import { platformImagesGridResult } from './platform-grid-utils'
import type {
  ContainerImageBuildKind,
  ContainerImageRecipeInput,
  PlatformImagesGridResult,
  PlatformImagesGridQuery,
  StartContainerImageBuildInput
} from '@/shared/contracts/platform'

const pullInput = z.object({
  registry: z.enum(['docker-hub', 'custom', 'from-reference']),
  draft: z.string().max(512),
  hostId: dockerHostId
})

/** The images of Rebroid's own host, where devices run and images are built. */
export const listPlatformImagesAction = async () => {
  await requireAdmin()
  return orchestratorPlatformClient.listPlatformImages(localDockerHostId)
}

/** Images a device form can offer: the platform list for administrators, and none for anyone else. */
export const listSelectableRuntimeImagesAction = async () => {
  const user = await getCurrentUser()
  return user.isPlatformAdmin ? orchestratorPlatformClient.listPlatformImages(localDockerHostId) : []
}

export const listPlatformImagesGridAction = async (
  requestedQuery: PlatformImagesGridQuery = {}
): Promise<PlatformImagesGridResult> => {
  const query = parseActionInput(imagesGridQuery, requestedQuery)
  await requireAdmin()
  const { rows, ...hosts } = await readDockerHosts(orchestratorPlatformClient.listPlatformImages)
  return { ...platformImagesGridResult(rows, query), ...hosts }
}

export const getPlatformImageAction = async (image: PlatformResourceInput) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, resourceOnHost(image))
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformImage(hostId, id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(hostId, details.relatedContainers) }
}

export const pullPlatformImageAction = async (
  requestedRegistry: string,
  requestedDraft: string,
  requestedHostId: string = localDockerHostId
) =>
  runSafeAction(
    async () => {
      const { registry, draft, hostId } = parseActionInput(pullInput, {
        registry: requestedRegistry,
        draft: requestedDraft,
        hostId: requestedHostId
      })
      const image = resolveManualImageReference(registry, draft)
      if (!image) {
        let message = 'Enter a Docker Hub image such as alpine:3 or redroid/redroid:latest.'
        if (registry === 'custom') message = 'Enter a full image reference such as ghcr.io/owner/image:tag.'
        if (registry === 'from-reference') message = 'This image does not have a valid registry reference.'
        throw new PublicActionError(message, { code: 'validation', status: 400, fieldErrors: { image: [message] } })
      }

      return runAuditedDockerHostAction({
        action: 'docker.image.pull',
        operation: () => orchestratorPlatformClient.startPlatformImagePull(hostId, image),
        resourceType: 'docker_image',
        target: { hostId, id: image }
      })
    },
    {
      fallbackMessage: 'Could not pull the image. Check the image reference and registry access, then try again.',
      logLabel: 'pullPlatformImageAction failed'
    }
  )

export const removePlatformImageAction = async (image: PlatformResourceInput, requestedForce = false) =>
  runSafeAction(
    () => {
      const { hostId, id, force } = parseActionInput(platformRemoveInput, {
        ...resourceOnHost(image),
        force: requestedForce
      })
      return runAuditedDockerHostAction({
        action: 'docker.image.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformImage(hostId, id, force),
        resourceType: 'docker_image',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove image.', logLabel: 'removePlatformImageAction failed' }
  )

/** One at a time: Docker refuses to remove an image that another image was built from. */
export const removePlatformImagesAction = async (images: PlatformResourceInput[]) =>
  runBulk(images, image => removePlatformImageAction(image), { concurrency: 1 })

export const listImageBuildContextFilesAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listImageBuildContextFiles()
}

export const removeImageBuildContextFileAction = async (fileId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(buildContextFileTarget, { id: fileId })
      return runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.context_file.remove',
        operation: () => orchestratorPlatformClient.removeImageBuildContextFile(id),
        resourceType: 'docker_image_build_context_file',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not remove context file.', logLabel: 'removeImageBuildContextFileAction failed' }
  )

export const listImageBuildRecipesAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listImageBuildRecipes()
}

export const createImageBuildRecipeAction = async (request: ContainerImageRecipeInput) =>
  runSafeAction(
    () => {
      const input = parseActionInput(imageRecipeInput, request)
      return runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.recipe.create',
        details: { targetImage: input.targetImage, baseImage: input.baseImage },
        operation: () => orchestratorPlatformClient.createImageBuildRecipe(input),
        resourceType: 'docker_image_build_recipe',
        resourceId: input.targetImage
      })
    },
    { fallbackMessage: 'Could not create image build recipe.', logLabel: 'createImageBuildRecipeAction failed' }
  )

export const getLatestImageBuildAction = async (requestedBuildKind: ContainerImageBuildKind) => {
  const { buildKind } = parseActionInput(latestImageBuildQuerySchema, { buildKind: requestedBuildKind })
  await requireAdmin()
  return orchestratorPlatformClient.getLatestImageBuild(buildKind)
}

export const startImageBuildAction = async (request: StartContainerImageBuildInput) =>
  runSafeAction(
    () => {
      const input = parseActionInput(imageBuildInput, request)
      return runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.start',
        details: { targetImage: input.targetImage, baseImage: input.baseImage },
        operation: () => orchestratorPlatformClient.startImageBuild(input),
        resourceType: 'docker_image_build',
        resourceId: input.targetImage
      })
    },
    { fallbackMessage: 'Could not start image build.', logLabel: 'startImageBuildAction failed' }
  )

export const listGappsBuildPresetsAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listGappsBuildPresets()
}
