import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { parseRouteInput } from '@/server/http/route-input'
import { findPlatformImageByReference } from '@/shared/model/runtime-image/runtime-image-metadata'
import { OrchestratorRequestError } from '../request'
import { orchestratorPlatformClient } from './client'
import type { ImagePullProgress, PlatformImagePull, StartedImagePull } from '@/shared/contracts/platform'

/** What a pull says besides is worth no longer wait. */
const imageReadTimeoutMs = 5_000

/** Null for an image that the host does not have, and undefined when that could not be read. */
const readImage = async (hostId: string, id: string) => {
  try {
    return await orchestratorPlatformClient.getPlatformImage(hostId, id, AbortSignal.timeout(imageReadTimeoutMs))
  } catch (error) {
    if (!(error instanceof OrchestratorRequestError)) throw error
    return error.status === 404 ? null : undefined
  }
}

/** Starts a pull, and says which image has the name now, because that one loses it to the new one. */
export const startImagePull = async (hostId: string, image: string, userId: string): Promise<StartedImagePull> => {
  const current = await readImage(hostId, image)
  const pull = await orchestratorPlatformClient.startPlatformImagePull(hostId, image, userId)
  return { ...pull, replacesId: current?.image.id }
}

const replacedImage = async (
  { hostId, image }: PlatformImagePull,
  oldId: string
): Promise<ImagePullProgress['replaced']> => {
  const old = await readImage(hostId, oldId)
  if (old === undefined) return null
  if (old && findPlatformImageByReference([old.image], image)) return { newer: false, containers: 0 }
  return { newer: true, containers: old?.relatedContainers.length ?? 0 }
}

const pullInput = z.object({ jobId: z.uuid(), replacesId: actionId.nullable() })

/** How a pull goes and, once it is over, what became of the image that had the name before. */
export const readImagePull = async (requested: {
  jobId: string
  replacesId: string | null
}): Promise<ImagePullProgress> => {
  await requireActingAdmin('api')
  const { jobId, replacesId } = parseRouteInput(pullInput, requested)
  const pull = await orchestratorPlatformClient.getPlatformImagePull(jobId)
  return { ...pull, replaced: pull.phase === 'pulled' && replacesId ? await replacedImage(pull, replacesId) : null }
}
