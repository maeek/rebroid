'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '../features'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { resolveManualImageReference } from './manual-image-reference'
import { runAuditedPlatformAction } from './platform-audit'
import { platformImagesGridResult } from './platform-grid-utils'
import type {
  ContainerImageBuildKind,
  ContainerImageRecipeInput,
  PlatformImagesGridResult,
  PlatformImagesGridQuery,
  StartContainerImageBuildInput
} from '@/shared/contracts/platform'

export const listPlatformImagesAction = async () => {
  await requireAdmin()
  return orchestratorPlatformClient.listPlatformImages()
}

/** Images a device form can offer: the platform list for administrators, and none for anyone else. */
export const listSelectableRuntimeImagesAction = async () => {
  const user = await getCurrentUser()
  return user.isPlatformAdmin ? orchestratorPlatformClient.listPlatformImages() : []
}

export const listPlatformImagesGridAction = async (
  query: PlatformImagesGridQuery = {}
): Promise<PlatformImagesGridResult> => {
  await requireAdmin()
  return platformImagesGridResult(await orchestratorPlatformClient.listPlatformImages(), query)
}

export const getPlatformImageAction = async (id: string) => {
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformImage(id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(details.relatedContainers) }
}

export const pullPlatformImageAction = async (registry: string, draft: string) =>
  runSafeAction(
    async () => {
      const image = resolveManualImageReference(registry, draft)
      if (!image) {
        let message = 'Enter a Docker Hub image such as alpine:3 or redroid/redroid:latest.'
        if (registry === 'custom') message = 'Enter a full image reference such as ghcr.io/owner/image:tag.'
        if (registry === 'from-reference') message = 'This image does not have a valid registry reference.'
        throw new PublicActionError(message, { code: 'validation', status: 400, fieldErrors: { image: [message] } })
      }

      return runAuditedPlatformAction({
        action: 'docker.image.pull',
        operation: () => orchestratorPlatformClient.startPlatformImagePull({ image }),
        resourceType: 'docker_image',
        resourceId: image
      })
    },
    {
      fallbackMessage: 'Could not pull the image. Check the image reference and registry access, then try again.',
      logLabel: 'pullPlatformImageAction failed'
    }
  )

export const removePlatformImageAction = async (id: string, force = false) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        action: 'docker.image.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformImage(id, force),
        resourceType: 'docker_image',
        resourceId: id
      }),
    { fallbackMessage: 'Could not remove image.', logLabel: 'removePlatformImageAction failed' }
  )

export const listImageBuildContextFilesAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listImageBuildContextFiles()
}

export const removeImageBuildContextFileAction = async (id: string) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.context_file.remove',
        operation: () => orchestratorPlatformClient.removeImageBuildContextFile(id),
        resourceType: 'docker_image_build_context_file',
        resourceId: id
      }),
    { fallbackMessage: 'Could not remove context file.', logLabel: 'removeImageBuildContextFileAction failed' }
  )

export const listImageBuildRecipesAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listImageBuildRecipes()
}

export const createImageBuildRecipeAction = async (input: ContainerImageRecipeInput) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.recipe.create',
        details: { targetImage: input.targetImage, baseImage: input.baseImage },
        operation: () => orchestratorPlatformClient.createImageBuildRecipe(input),
        resourceType: 'docker_image_build_recipe',
        resourceId: input.targetImage
      }),
    { fallbackMessage: 'Could not create image build recipe.', logLabel: 'createImageBuildRecipeAction failed' }
  )

export const getLatestImageBuildAction = async (buildKind: ContainerImageBuildKind) => {
  await requireAdmin()
  return orchestratorPlatformClient.getLatestImageBuild(buildKind)
}

export const startImageBuildAction = async (input: StartContainerImageBuildInput) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        feature: 'feature.image-builder',
        action: 'docker.image_build.start',
        details: { targetImage: input.targetImage, baseImage: input.baseImage },
        operation: () => orchestratorPlatformClient.startImageBuild(input),
        resourceType: 'docker_image_build',
        resourceId: input.targetImage
      }),
    { fallbackMessage: 'Could not start image build.', logLabel: 'startImageBuildAction failed' }
  )

export const listGappsBuildPresetsAction = async () => {
  await requireAdmin()
  await requireFeature('feature.image-builder')
  return orchestratorPlatformClient.listGappsBuildPresets()
}
