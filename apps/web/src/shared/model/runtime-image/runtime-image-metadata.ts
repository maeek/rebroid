import { resolveRuntimeImageMetadata, type RuntimeImageKind } from '@rebroid/android-application-core/redroid-runtime'
import { imageDisplayName } from './image-display-name'
import type { PlatformImage } from '@/shared/contracts/platform'

/** Spells a Docker Hub reference in full, so `redroid/redroid:14` and `docker.io/redroid/redroid:14` compare equal. */
const dockerHubReference = (reference: string) => {
  const [first = '', ...rest] = reference.split('/')
  const hasRegistry = rest.length > 0 && (first.includes('.') || first.includes(':') || first === 'localhost')
  if (hasRegistry) return reference
  return rest.length === 0 ? `docker.io/library/${reference}` : `docker.io/${reference}`
}

export const findPlatformImageByReference = (images: PlatformImage[], reference: string) => {
  const normalized = reference.trim()
  if (!normalized) return null

  const exact = images.find(
    image =>
      image.id === normalized ||
      image.shortId === normalized ||
      image.repoTags.includes(normalized) ||
      image.repoDigests.includes(normalized)
  )
  if (exact) return exact
  const qualified = dockerHubReference(normalized)
  return (
    images.find(image =>
      [...image.repoTags, ...image.repoDigests].some(candidate => dockerHubReference(candidate) === qualified)
    ) ?? null
  )
}

export const resolvePlatformImageRuntimeMetadata = (image: PlatformImage) =>
  resolveRuntimeImageMetadata({
    image: imageDisplayName(image),
    labels: image.labels,
    metadata: image.runtimeMetadata ?? null
  })

export const runtimeKindForImageReference = (
  images: PlatformImage[],
  reference: string,
  fallback: RuntimeImageKind = 'generic'
): RuntimeImageKind => {
  const image = findPlatformImageByReference(images, reference)
  if (image) {
    return resolvePlatformImageRuntimeMetadata(image).metadata.runtimeKind
  }

  return resolveRuntimeImageMetadata({ image: reference }).metadata.runtimeKind ?? fallback
}
