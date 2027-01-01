'use server'

import { latestImageBuildQuerySchema } from '@rebroid/core/contracts/container-images'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { getActingUser } from '@/server/auth/acting-user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { requireFeature } from '../features'
import {
  dockerHostId,
  imageBuildInput,
  imageRecipeInput,
  platformRemoveInput,
  platformResourceTarget
} from './action-input'
import { orchestratorPlatformClient as client } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { startImagePull } from './image-pulls'
import { resolveManualImageReference } from './manual-image-reference'
import { auditedDockerHostChange, auditedPlatformChange, dockerHostAction } from './platform-audit'
import { assertImageNameForToken } from './token-image-name'
import type { ContainerImageBuildKind, DockerResourceRef } from '@/shared/contracts/platform'

const requireImageBuilder = async () => {
  const admin = await requireActingAdmin()
  await requireFeature('feature.image-builder')
  return admin
}

const refusedReference = {
  'docker-hub': 'Enter a Docker Hub image such as nginx:latest or grafana/grafana:latest.',
  custom: 'Enter a full image reference such as ghcr.io/owner/image:tag.',
  'from-reference': 'This image does not have a valid registry reference.'
}

const pullInput = z.object({
  registry: z.enum(['docker-hub', 'custom', 'from-reference']),
  draft: z.string().max(512),
  hostId: dockerHostId
})

/** The images of Rebroid's own host, where devices run and images are built. */
export const listPlatformImagesAction = async () => {
  await requireActingAdmin()
  return client.listPlatformImages(localDockerHostId)
}

/** Images a device form can offer: the platform list for administrators, and none for anyone else. */
export const listSelectableRuntimeImagesAction = async () => {
  const user = await getActingUser()
  return user.isPlatformAdmin ? client.listPlatformImages(localDockerHostId) : []
}

export const getPlatformImageAction = async (image: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, image)
  await requireActingAdmin()
  const details = await client.getPlatformImage(hostId, id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(hostId, details.relatedContainers) }
}

export const pullPlatformImageAction = serverAction({
  access: () => requireActingAdmin(),
  input: pullInput,
  failure: 'Could not pull the image. Check the image reference and registry access, then try again.',
  run: ({ registry, draft, hostId }, admin) => {
    const image = resolveManualImageReference(registry, draft)
    if (!image) {
      const message = refusedReference[registry]
      throw new PublicActionError(message, { code: 'validation', status: 400, fieldErrors: { image: [message] } })
    }
    assertImageNameForToken(image)
    return auditedDockerHostChange(admin, {
      action: 'docker.image.pull',
      operation: adminId => startImagePull(hostId, image, adminId),
      resourceType: 'docker_image',
      target: { hostId, id: image }
    })
  }
})

export const removePlatformImageAction = dockerHostAction({
  input: platformRemoveInput,
  failure: 'Could not remove image.',
  action: 'docker.image.remove',
  resourceType: 'docker_image',
  details: ({ force }) => ({ force }),
  operation: ({ hostId, id, force }) => client.removePlatformImage(hostId, id, force)
})

/** One at a time: Docker refuses to remove an image that another image was built from. */
export const removePlatformImagesAction = async (images: DockerResourceRef[]) =>
  runBulk(images, removePlatformImageAction, { concurrency: 1 })

export const listImageBuildContextFilesAction = async () => {
  await requireImageBuilder()
  return client.listImageBuildContextFiles()
}

export const removeImageBuildContextFileAction = serverAction({
  access: requireImageBuilder,
  input: actionId,
  failure: 'Could not remove context file.',
  run: (id, admin) =>
    auditedPlatformChange(admin, {
      action: 'docker.image_build.context_file.remove',
      operation: () => client.removeImageBuildContextFile(id),
      resourceType: 'docker_image_build_context_file',
      resourceId: id
    })
})

export const listImageBuildRecipesAction = async () => {
  await requireImageBuilder()
  return client.listImageBuildRecipes()
}

export const createImageBuildRecipeAction = serverAction({
  access: requireImageBuilder,
  input: imageRecipeInput,
  failure: 'Could not create image build recipe.',
  run: (input, admin) => {
    assertImageNameForToken(input.targetImage)
    return auditedPlatformChange(admin, {
      action: 'docker.image_build.recipe.create',
      details: { targetImage: input.targetImage, baseImage: input.baseImage },
      operation: () => client.createImageBuildRecipe(input),
      resourceType: 'docker_image_build_recipe',
      resourceId: input.targetImage
    })
  }
})

export const getLatestImageBuildAction = async (requestedBuildKind: ContainerImageBuildKind) => {
  const { buildKind } = parseActionInput(latestImageBuildQuerySchema, { buildKind: requestedBuildKind })
  await requireActingAdmin()
  return client.getLatestImageBuild(buildKind)
}

export const startImageBuildAction = serverAction({
  access: requireImageBuilder,
  input: imageBuildInput,
  failure: 'Could not start image build.',
  run: (input, admin) => {
    assertImageNameForToken(input.targetImage)
    return auditedPlatformChange(admin, {
      action: 'docker.image_build.start',
      details: { targetImage: input.targetImage, baseImage: input.baseImage },
      operation: () => client.startImageBuild(input),
      resourceType: 'docker_image_build',
      resourceId: input.targetImage
    })
  }
})

export const listGappsBuildPresetsAction = async () => {
  await requireImageBuilder()
  return client.listGappsBuildPresets()
}
