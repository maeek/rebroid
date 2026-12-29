import {
  resolveRuntimeImageMetadata,
  type RuntimeImageKind,
  type RuntimeImageResolution
} from '@rebroid/core/android/redroid-runtime'
import { imageDisplayName } from './image-display-name'
import { fullImageReference } from './image-reference'
import type { PlatformImage } from '@/shared/contracts/platform'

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
  const qualified = fullImageReference(normalized)
  return (
    images.find(image =>
      [...image.repoTags, ...image.repoDigests].some(candidate => fullImageReference(candidate) === qualified)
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

/**
 * What Android an image holds and where that is known from, or null for an image that has nothing to do with Android.
 * The orchestrator answers with such facts for every image of its own host, so having them says nothing by itself.
 */
export const androidImageRuntime = (image: PlatformImage): RuntimeImageResolution | null => {
  const { metadata, source: resolvedFrom } = resolvePlatformImageRuntimeMetadata(image)
  const source = image.runtimeMetadataSource ?? resolvedFrom
  const hasAndroidFact =
    Boolean(metadata.androidVersion) || metadata.gmsMode !== 'none' || metadata.signatureSpoofing !== 'not_applicable'
  return metadata.runtimeKind === 'redroid' || (source === 'stored' && hasAndroidFact) ? { metadata, source } : null
}
